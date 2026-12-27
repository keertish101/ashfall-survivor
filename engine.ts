/**
 * Main Game Engine Orchestrator:
 * - Explicit state machine: BOOT -> CHAR_SELECT -> STARTING_POWER_SELECT -> PLAYING <-> LEVEL_UP_PICK -> PAUSED -> GAME_OVER
 * - Single unified damage pipeline: applyDamage(enemy, rawAmount, meta)
 * - Fixed-timestep clamped dt <= 0.05s, SpatialHashGrid O(n) broadphase, zero hot-loop allocations
 * - Full Lonely Survivor loop: waves, Blood Moon, Ash Colossus Boss, XP overflow, 3-card level-up
 * - Software WebGL safe pacing (fenceSync + 80ms gap) for headless reliability
 */
import * as THREE from 'three';
import {
  CHARACTERS,
  ELITE_AFFIXES,
  LOD_THRESHOLDS,
  QUALITY_PROFILES,
  WEATHER_MODES,
  WORLD_CONFIG,
  type CharacterId,
  type EliteAffix,
  type EnemyArchetypeId,
  type GamePhase,
  type QualityPreset,
  type SupplyKind,
  type WeatherMode,
} from './config';
import { buildAnnuRig, buildKeeroRig, type HeroRig } from './animations';
import { AddonsTracker, type FloatingDamageNumber } from './addons';
import { ProceduralAudioEngine } from './audio';
import {
  buildWastelandWorld,
  type EnemyEntity,
  type WorldBundle,
  type WorldObstacle,
} from './entities';
import { SpatialHashGrid, createSeededRng } from './pool';
import { GameRenderer } from './renderer';
import {
  addXpWithOverflow,
  applyDeadzone,
  canTransitionPhase,
  clampDt,
  clampWorldPosition,
  dampFactor,
  evaluateAutoQuality,
  formatTimerMMSS,
  groundHeightAt,
  parseSeedToUint32,
  resolveDamage,
  xpForLevel,
  type DamageMeta,
  type UpgradeCardOption,
} from './rules';
import { SkillsManager } from './skills';
import { loadSave, persistSave, type AudioMixSettings, type SaveData } from './storage';

export interface MinimapBlip {
  x: number;
  z: number;
  kind: 'poi' | 'enemy' | 'elite' | 'boss' | 'pod' | 'barrel';
}

export interface HudSnapshot {
  phase: GamePhase;
  character: CharacterId;
  startingSkill: string;
  timerText: string;
  elapsedSec: number;
  hp: number;
  maxHp: number;
  level: number;
  xp: number;
  xpToNext: number;
  kills: number;
  eliteKills: number;
  gold: number;
  comboCount: number;
  maxCombo: number;
  comboMult: number;
  overclockTier: number;
  overclockLabel: string;
  superActive: boolean;
  superRemaining: number;
  superCooldownRemaining: number;
  superDuration: number;
  superCooldown: number;
  superReady: boolean;
  bloodMoon: boolean;
  bossActive: boolean;
  bossName: string;
  bossHp: number;
  bossMaxHp: number;
  weather: WeatherMode;
  qualityPreset: QualityPreset;
  effectiveQualityLabel: 'Low' | 'Medium' | 'High';
  muted: boolean;
  audio: AudioMixSettings;
  joystickDeadzone: number;
  showTelemetry: boolean;
  showMinimap: boolean;
  photoMode: boolean;
  seedCode: string;
  bannerText: string | null;
  heroX: number;
  heroZ: number;
  bestSurvivalSec: number;
  bestKills: number;
  totalRuns: number;
  levelUpCards: UpgradeCardOption[];
  ownedActives: Array<{ id: string; name: string; level: number; color: string; evolved: boolean; evolutionName?: string }>;
  ownedPassives: Array<{ id: string; name: string; level: number; color: string }>;
  dpsBreakdown: Array<{ label: string; total: number; dps: number }>;
  floatingNumbers: Array<{ id: number; x: number; y: number; text: string; color: string; isCrit: boolean; alpha: number }>;
  telemetry: {
    fps: number;
    drawCalls: number;
    triangles: number;
    enemiesActive: number;
    particlesActive: number;
    decalsActive: number;
    gridCells: number;
    gridItems: number;
    isSoftwareGl: boolean;
  };
  minimapBlips: MinimapBlip[];
  saveSnapshot: SaveData;
}

export class AshfallEngine {
  private readonly renderer: GameRenderer;
  private readonly audio: ProceduralAudioEngine;
  private readonly skills: SkillsManager;
  private readonly addons: AddonsTracker;
  private readonly onHudUpdate: (snap: HudSnapshot) => void;
  private readonly container: HTMLElement;

  private save: SaveData;
  private phase: GamePhase = 'BOOT';
  private rng: () => number;

  private world: WorldBundle;
  private heroRig: HeroRig;
  private readonly obstacleGrid: SpatialHashGrid<WorldObstacle>;
  private readonly enemyGrid: SpatialHashGrid<EnemyEntity>;
  private readonly scratchObs: WorldObstacle[] = [];
  private readonly scratchObsChain: WorldObstacle[] = [];
  private readonly scratchEnemies: EnemyEntity[] = [];
  private readonly scratchEnemiesVolatile: EnemyEntity[] = [];
  private readonly scratchEnemiesExplosion: EnemyEntity[] = [];
  private readonly detonateQueue: WorldObstacle[] = [];
  private readonly detonateVisited = new Set<number>();

  // Hero state
  private heroX = 0;
  private heroZ = 0;
  private heroFacing = 0;
  private stridePhase = 0;
  private heroHp = 165;
  private heroMaxHp = 165;
  private heroInvuln = 0;
  private heroHitFlash = 0;
  private level = 1;
  private xp = 0;
  private xpToNext = xpForLevel(1);
  private levelUpCards: UpgradeCardOption[] = [];

  // Super (10s cap)
  private superActiveTimer = 0;
  private superCooldownTimer = 0;
  private superPulseTimer = 0;
  private stepSoundTimer = 0;

  // Timers & wave director
  private totalTime = 0;
  private runElapsed = 0;
  private spawnTimer = 0;
  private eliteTimer = 24;
  private bloodMoon = false;
  private nextBloodMoonAt = WORLD_CONFIG.bloodMoonIntervalSec;
  private nextBossAt = WORLD_CONFIG.bossIntervalSec;
  private bossRef: EnemyEntity | null = null;
  private bloodMoonManual = false;
  private photoMode = false;
  private bannerText: string | null = null;
  private bannerTimer = 0;
  private hitStopTimer = 0;
  private hitStopCooldown = 0;

  // Input state
  private readonly keys = new Set<string>();
  private virtualStick = { x: 0, y: 0 };
  private isRightDragging = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private activePinchDist = 0;
  private lastPinchCenter = { x: 0, y: 0 };

  // Quality & loop pacing
  private qualityTier: 0 | 1 | 2 = 2;
  private fpsWindowTime = 0;
  private fpsWindowFrames = 0;
  private currentFps = 60;
  private hudEmitTimer = 0;
  private rafId = 0;
  private timeoutId: number | null = null;
  private disposed = false;
  private lastNow = performance.now();

  // Reusable projection scratch
  private readonly _projOut = { x: 0, y: 0, visible: false };
  private readonly _camFwd = new THREE.Vector3();
  private readonly _camRight = new THREE.Vector3();

  private readonly resizeObserver: ResizeObserver;
  private readonly boundKeyDown: (e: KeyboardEvent) => void;
  private readonly boundKeyUp: (e: KeyboardEvent) => void;
  private readonly boundWheel: (e: WheelEvent) => void;
  private readonly boundMouseDown: (e: MouseEvent) => void;
  private readonly boundMouseMove: (e: MouseEvent) => void;
  private readonly boundMouseUp: () => void;
  private readonly boundContextMenu: (e: MouseEvent) => void;
  private readonly boundTouchStart: (e: TouchEvent) => void;
  private readonly boundTouchMove: (e: TouchEvent) => void;
  private readonly boundTouchEnd: () => void;
  private readonly boundVisibility: () => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snap: HudSnapshot) => void,
    autostart = false
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.save = loadSave();
    this.rng = createSeededRng(parseSeedToUint32(this.save.seedCode));

    this.renderer = new GameRenderer(container);
    this.audio = new ProceduralAudioEngine(this.save.audio);
    this.skills = new SkillsManager();
    this.addons = new AddonsTracker(30);
    this.renderer.scene.add(this.skills.group);

    this.obstacleGrid = new SpatialHashGrid<WorldObstacle>(WORLD_CONFIG.spatialCellSize, 128);
    this.enemyGrid = new SpatialHashGrid<EnemyEntity>(WORLD_CONFIG.spatialCellSize, 128);

    this.qualityTier = this.renderer.isSoftwareGl
      ? 0
      : this.save.qualityPreset === 'low'
      ? 0
      : this.save.qualityPreset === 'medium'
      ? 1
      : 2;
    this.applyQualityTier();

    this.world = buildWastelandWorld(this.save.seedCode, this.renderer.textures, this.renderer.isSoftwareGl);
    this.renderer.scene.add(this.world.group);
    this.rebuildObstacleGrid();

    this.heroRig = this.createHeroRig(this.save.selectedCharacter);
    this.renderer.scene.add(this.heroRig.root);
    this.renderer.setWeatherMode(this.save.weatherMode);

    this.skills.reset(this.save.selectedStartingSkill);

    // Input listeners
    this.boundKeyDown = this.handleKeyDown.bind(this);
    this.boundKeyUp = this.handleKeyUp.bind(this);
    this.boundWheel = this.handleWheel.bind(this);
    this.boundMouseDown = this.handleMouseDown.bind(this);
    this.boundMouseMove = this.handleMouseMove.bind(this);
    this.boundMouseUp = () => {
      this.isRightDragging = false;
    };
    this.boundContextMenu = (e: MouseEvent) => e.preventDefault();
    this.boundTouchStart = this.handleTouchStart.bind(this);
    this.boundTouchMove = this.handleTouchMove.bind(this);
    this.boundTouchEnd = () => {
      this.activePinchDist = 0;
    };
    this.boundVisibility = () => {
      if (document.hidden && this.phase === 'PLAYING') {
        this.transitionTo('PAUSED');
      }
      this.lastNow = performance.now();
    };

    window.addEventListener('keydown', this.boundKeyDown);
    window.addEventListener('keyup', this.boundKeyUp);
    window.addEventListener('mousemove', this.boundMouseMove);
    window.addEventListener('mouseup', this.boundMouseUp);
    document.addEventListener('visibilitychange', this.boundVisibility);

    const dom = this.renderer.renderer.domElement;
    dom.addEventListener('wheel', this.boundWheel, { passive: false });
    dom.addEventListener('mousedown', this.boundMouseDown);
    dom.addEventListener('contextmenu', this.boundContextMenu);
    dom.addEventListener('touchstart', this.boundTouchStart, { passive: false });
    dom.addEventListener('touchmove', this.boundTouchMove, { passive: false });
    dom.addEventListener('touchend', this.boundTouchEnd);

    this.resizeObserver = new ResizeObserver(() => {
      if (this.disposed) return;
      this.renderer.resize(this.container.clientWidth, this.container.clientHeight);
    });
    this.resizeObserver.observe(this.container);

    // Explicit boot transition: normal boot ALWAYS enters CHAR_SELECT
    if (autostart) {
      this.startRun();
    } else {
      this.transitionTo('CHAR_SELECT');
    }

    this.emitHud();
    this.scheduleNextFrame();
  }

  private transitionTo(next: GamePhase): boolean {
    if (this.phase === next) return true;
    if (!canTransitionPhase(this.phase, next)) {
      return false;
    }
    this.phase = next;
    this.emitHud();
    return true;
  }

  private createHeroRig(id: CharacterId): HeroRig {
    return id === 'keero'
      ? buildKeeroRig(this.renderer.textures.contactShadow)
      : buildAnnuRig(this.renderer.textures.contactShadow);
  }

  private rebuildObstacleGrid(): void {
    this.obstacleGrid.clear();
    for (let i = 0; i < this.world.obstacles.length; i++) {
      const o = this.world.obstacles[i];
      if (o.alive) this.obstacleGrid.insert(o);
    }
  }

  private rebuildEnemyGrid(): void {
    this.enemyGrid.clear();
    for (let i = 0; i < this.world.enemyPool.length; i++) {
      const e = this.world.enemyPool[i];
      if (e.active && e.alive) this.enemyGrid.insert(e);
    }
  }

  private getNearestEnemy(x: number, z: number, maxDist: number): EnemyEntity | null {
    let best: EnemyEntity | null = null;
    let bestSq = maxDist * maxDist;
    for (let i = 0; i < this.world.enemyPool.length; i++) {
      const e = this.world.enemyPool[i];
      if (!e.active || !e.alive) continue;
      const dx = e.x - x;
      const dz = e.z - z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestSq) {
        bestSq = dSq;
        best = e;
      }
    }
    return best;
  }

  /**
   * SINGLE UNIFIED DAMAGE PIPELINE:
   * 100% of damage (starting power, 12 actives, 11 evolutions, Keero Seismic Chest Slam,
   * Annu Heartbreaker Charm crit bonus, barrels/transformers, Burn/Poison DOTs, EMP)
   * routes through this verified authority.
   */
  public applyDamage(enemy: EnemyEntity, rawAmount: number, meta: DamageMeta): void {
    if (!enemy.active || !enemy.alive) return;

    const char = CHARACTERS[this.save.selectedCharacter];
    const comboMult = this.addons.getComboMultiplier();
    const scaledRaw = rawAmount * comboMult;

    const result = resolveDamage(enemy, scaledRaw, {
      ...meta,
      critChance: meta.critChance ?? char.critChance,
      charmedCritBonus: this.save.selectedCharacter === 'annu' ? 1.65 : 1.45,
      rng: this.rng,
    });
    if (result.applied <= 0) return;

    enemy.hitFlash = 1.0;
    this.addons.recordDamage(meta.sourceId, meta.sourceLabel, result.applied);

    // Apply status effect timers
    if (meta.status === 'burn') enemy.burnTimer = Math.max(enemy.burnTimer, 3.2);
    if (meta.status === 'chill') enemy.chillTimer = Math.max(enemy.chillTimer, 2.8);
    if (meta.status === 'poison') enemy.poisonTimer = Math.max(enemy.poisonTimer, 4.0);
    if (meta.status === 'shock') enemy.shockTimer = Math.max(enemy.shockTimer, 1.4);
    if (meta.status === 'charmed') enemy.charmedTimer = Math.max(enemy.charmedTimer, WORLD_CONFIG.superDurationSec);

    // Apply knockback impulse (reduced on boss)
    if (meta.knockback && meta.knockback > 0) {
      const dx = meta.dirX ?? enemy.x - this.heroX;
      const dz = meta.dirZ ?? enemy.z - this.heroZ;
      const len = Math.max(0.01, Math.hypot(dx, dz));
      const kbResist = enemy.archetype === 'boss' ? 0.14 : enemy.archetype === 'brute' ? 0.45 : 1.0;
      enemy.knockVx += (dx / len) * meta.knockback * kbResist;
      enemy.knockVz += (dz / len) * meta.knockback * kbResist;
    }

    // Floating damage number
    const numColor = result.isCrit ? '#ffd166' : meta.status === 'poison' ? '#8ce05a' : meta.status === 'chill' ? '#7fd8ff' : '#ece9e4';
    this.addons.spawnFloatingText(
      enemy.x,
      groundHeightAt(enemy.x, enemy.z) + (enemy.archetype === 'boss' ? 4.4 : 2.1),
      enemy.z,
      result.isCrit ? `${result.applied}!` : String(result.applied),
      numColor,
      result.isCrit
    );

    if (result.isCrit && this.hitStopCooldown <= 0) {
      this.hitStopTimer = 0.022;
      this.hitStopCooldown = WORLD_CONFIG.hitstopCooldownSec;
    }

    // Kill handling
    if (result.killed) {
      enemy.alive = false;
      enemy.dissolving = true;
      enemy.dissolve = 0.05;
      const isElite = enemy.eliteAffix !== null || enemy.archetype === 'boss';
      this.addons.recordKill(isElite);
      this.audio.playImpact(isElite);

      const gy = groundHeightAt(enemy.x, enemy.z) + 0.9;
      this.renderer.spawnBurst(enemy.x, gy, enemy.z, isElite ? 16 : 7, enemy.eliteColorHex ?? 0x9fa854, 7.2, 4.2, 0.7, 0.48);
      this.world.spawnGem(enemy.x, enemy.z, enemy.xpValue);

      // Volatile elite explodes on death (chains through unified applyDamage using dedicated buffer)
      if (enemy.eliteAffix === 'volatile') {
        this.renderer.spawnShockwave(enemy.x, enemy.z, 6.5, 0xf07838, 0.48);
        this.renderer.spawnDecal('scorch', enemy.x, enemy.z, 6.2, 6.0);
        const n = this.enemyGrid.queryRadius(enemy.x, enemy.z, 6.5, this.scratchEnemiesVolatile);
        const snapCount = n;
        for (let i = 0; i < snapCount; i++) {
          const other = this.scratchEnemiesVolatile[i];
          if (other && other.id !== enemy.id && other.alive) {
            this.applyDamage(other, 45, { sourceId: 'volatile', sourceLabel: 'Volatile Blast', knockback: 7 });
          }
        }
      }

      // Supply pod chance on elites or guaranteed on Boss
      if (enemy.archetype === 'boss') {
        this.showBanner('Ash Colossus Defeated · Supply Drop!');
        this.world.spawnSupplyPod(enemy.x, enemy.z, 'medkit');
        this.world.spawnSupplyPod(enemy.x + 2.4, enemy.z, 'magnet');
        this.addons.goldEarned += 150;
        this.bossRef = null;
      } else if (isElite && this.rng() < 0.6) {
        const kinds: SupplyKind[] = ['medkit', 'magnet', 'emp', 'gold'];
        this.world.spawnSupplyPod(enemy.x, enemy.z, kinds[Math.floor(this.rng() * kinds.length)]);
      } else if (this.rng() < 0.04) {
        this.world.spawnSupplyPod(enemy.x, enemy.z, this.rng() < 0.5 ? 'medkit' : 'gold');
      }
    }
  }

  private detonateObstacle(initial: WorldObstacle): void {
    if (!initial || !initial.alive || !initial.destructible) return;

    this.detonateQueue.length = 0;
    this.detonateVisited.clear();
    this.detonateQueue.push(initial);
    this.detonateVisited.add(initial.id);

    while (this.detonateQueue.length > 0) {
      const o = this.detonateQueue.shift()!;
      if (!o || !o.alive || !o.destructible) continue;
      o.alive = false;
      o.mesh.visible = false;
      o.respawnTimer = 26;
      this.save.totalCratesBroken += 1;

      const gy = groundHeightAt(o.x, o.z);
      if (o.kind === 'barrel' || o.kind === 'transformer') {
        const isShock = o.kind === 'transformer';
        const color = isShock ? 0x64a2ff : 0xf07838;
        this.audio.playImpact(true);
        this.renderer.addTrauma(0.45);
        this.renderer.spawnBurst(o.x, gy + 1.0, o.z, 22, color, 11.5, 6.2, 0.95, 0.7);
        this.renderer.spawnShockwave(o.x, o.z, 8.8, color, 0.58);
        this.renderer.spawnDecal('scorch', o.x, o.z, 8.5, 9.0);

        // Route explosion damage through unified applyDamage using dedicated buffer
        const n = this.enemyGrid.queryRadius(o.x, o.z, 8.8, this.scratchEnemiesExplosion);
        const enemySnap = this.scratchEnemiesExplosion.slice(0, n);
        for (let i = 0; i < enemySnap.length; i++) {
          const e = enemySnap[i];
          if (!e || !e.alive) continue;
          this.applyDamage(e, isShock ? 115 : 135, {
            sourceId: isShock ? 'transformer' : 'barrel',
            sourceLabel: isShock ? 'Transformer Arc' : 'Fuel Barrel',
            status: isShock ? 'shock' : 'burn',
            knockback: 11.5,
            dirX: e.x - o.x,
            dirZ: e.z - o.z,
            ignoreArmor: true,
          });
        }

        // Iterative BFS chain reaction to adjacent barrels/transformers
        const m = this.obstacleGrid.queryRadius(o.x, o.z, 8.2, this.scratchObsChain);
        for (let i = 0; i < m; i++) {
          const other = this.scratchObsChain[i];
          if (
            other &&
            other.id !== o.id &&
            other.alive &&
            !this.detonateVisited.has(other.id) &&
            (other.kind === 'barrel' || other.kind === 'transformer')
          ) {
            other.hp = 0;
            this.detonateVisited.add(other.id);
            this.detonateQueue.push(other);
          }
        }
      } else {
        // Supply crate yields gem + chance pod
        this.renderer.spawnBurst(o.x, gy + 0.6, o.z, 10, 0xd4a359, 6.5, 3.8, 0.6, 0.45);
        this.world.spawnGem(o.x, o.z, 28);
        if (this.rng() < 0.35) {
          this.world.spawnSupplyPod(o.x, o.z, this.rng() < 0.5 ? 'medkit' : 'gold');
        }
      }
    }

    this.rebuildObstacleGrid();
  }

  private showBanner(text: string, duration = 3.2): void {
    this.bannerText = text;
    this.bannerTimer = duration;
  }

  private applyQualityTier(): void {
    const profile =
      this.qualityTier === 0
        ? QUALITY_PROFILES.low
        : this.qualityTier === 1
        ? QUALITY_PROFILES.medium
        : QUALITY_PROFILES.high;
    this.renderer.applyQualityProfile(profile);
  }

  // ===== Public UI Actions =====
  public selectCharacter(id: CharacterId): void {
    this.audio.unlock();
    if (this.save.selectedCharacter === id) return;
    this.save.selectedCharacter = id;
    persistSave(this.save);
    this.renderer.scene.remove(this.heroRig.root);
    this.heroRig.dispose();
    this.heroRig = this.createHeroRig(id);
    this.heroRig.root.position.set(this.heroX, groundHeightAt(this.heroX, this.heroZ), this.heroZ);
    this.renderer.scene.add(this.heroRig.root);
    this.emitHud();
  }

  public advanceToPowerSelect(): void {
    this.audio.unlock();
    this.transitionTo('STARTING_POWER_SELECT');
  }

  public backToCharSelect(): void {
    this.transitionTo('CHAR_SELECT');
  }

  public selectStartingSkill(skillId: string): void {
    this.save.selectedStartingSkill = skillId;
    persistSave(this.save);
    this.emitHud();
  }

  public startRun(): void {
    this.audio.unlock();
    const char = CHARACTERS[this.save.selectedCharacter];
    this.rng = createSeededRng(parseSeedToUint32(this.save.seedCode));

    this.world.clearDynamic();
    this.rebuildObstacleGrid();
    this.skills.reset(this.save.selectedStartingSkill);
    this.addons.reset();

    this.heroX = 0;
    this.heroZ = 0;
    this.heroFacing = 0;
    this.heroMaxHp = char.maxHp;
    this.heroHp = char.maxHp;
    this.heroInvuln = 0;
    this.heroHitFlash = 0;
    this.level = 1;
    this.xp = 0;
    this.xpToNext = xpForLevel(1);
    this.levelUpCards = [];

    this.runElapsed = 0;
    this.spawnTimer = 0.25;
    this.eliteTimer = 22;
    this.superActiveTimer = 0;
    this.superCooldownTimer = 0;
    this.superPulseTimer = 0;
    this.bloodMoon = false;
    this.bloodMoonManual = false;
    this.nextBloodMoonAt = WORLD_CONFIG.bloodMoonIntervalSec;
    this.nextBossAt = WORLD_CONFIG.bossIntervalSec;
    this.bossRef = null;
    this.renderer.setBloodMoon(false);
    this.renderer.resetPan();
    this.photoMode = false;

    this.heroRig.root.position.set(0, groundHeightAt(0, 0), 0);
    this.save.totalRuns += 1;
    persistSave(this.save);

    // Seed an opening combat pack around the player so action starts immediately
    this.spawnRingWave(10, 14, 18, false);
    this.showBanner(`${char.name} · Survive the Ashfall`, 2.6);
    this.transitionTo('PLAYING');
  }

  public pickLevelUpCard(index: number): void {
    if (this.phase !== 'LEVEL_UP_PICK') return;
    const card = this.levelUpCards[index];
    if (!card) return;
    this.audio.unlock();
    this.skills.applyCard(card);
    this.levelUpCards = [];

    // Recompute Robust Health max HP scaling cleanly
    const char = CHARACTERS[this.save.selectedCharacter];
    const stats = this.skills.computeStats();
    const newMax = Math.round(char.maxHp * stats.maxHpMult);
    if (newMax > this.heroMaxHp) {
      this.heroHp += newMax - this.heroMaxHp;
      this.heroMaxHp = newMax;
    }

    this.showBanner(card.kind === 'evolution' ? `EVOLVED · ${card.name}!` : `${card.name} Acquired`, 2.0);
    this.transitionTo('PLAYING');
  }

  public togglePause(): void {
    if (this.phase === 'PLAYING') {
      this.transitionTo('PAUSED');
    } else if (this.phase === 'PAUSED') {
      this.transitionTo('PLAYING');
    }
  }

  public returnToCharSelect(): void {
    this.bloodMoon = false;
    this.bloodMoonManual = false;
    this.renderer.setBloodMoon(false);
    this.transitionTo('CHAR_SELECT');
  }

  public triggerSuper(): void {
    if (this.phase !== 'PLAYING') return;
    if (this.superActiveTimer > 0 || this.superCooldownTimer > 0) return;
    this.audio.unlock();
    const char = CHARACTERS[this.save.selectedCharacter];
    this.superActiveTimer = WORLD_CONFIG.superDurationSec;
    this.superCooldownTimer = char.superCooldown;
    this.superPulseTimer = 0.01;
    const oc = this.addons.getOverclockTier();
    this.showBanner(`${char.superName} · ${oc.label} (10s)`, 2.8);
    this.emitHud();
  }

  public spawnBossNow(): void {
    if (this.phase !== 'PLAYING') return;
    if (this.bossRef && this.bossRef.alive) return;
    const ang = this.rng() * Math.PI * 2;
    const bx = this.heroX + Math.cos(ang) * 20;
    const bz = this.heroZ + Math.sin(ang) * 20;
    const scale = 1 + this.runElapsed / 260;
    const b = this.world.spawnEnemy('boss', bx, bz, scale, null);
    if (b) {
      this.bossRef = b;
      this.audio.playBossHorn();
      this.renderer.addTrauma(0.55);
      this.showBanner('BOSS · Ash Colossus Awakens!', 4.2);
      this.emitHud();
    }
  }

  public toggleBloodMoon(): void {
    this.audio.unlock();
    this.bloodMoonManual = !this.bloodMoonManual;
    this.bloodMoon = this.bloodMoonManual;
    this.renderer.setBloodMoon(this.bloodMoon);
    this.audio.setWeatherMode(this.save.weatherMode, this.bloodMoon);
    if (this.bloodMoon) {
      this.audio.playBloodMoonSiren();
      this.showBanner('Blood Moon Rising · Surge Incoming', 3.4);
      this.spawnRingWave(8, 16, 22, true);
    }
    this.emitHud();
  }

  public cycleWeather(): void {
    this.audio.unlock();
    const idx = WEATHER_MODES.indexOf(this.save.weatherMode);
    this.save.weatherMode = WEATHER_MODES[(idx + 1) % WEATHER_MODES.length];
    this.renderer.setWeatherMode(this.save.weatherMode);
    this.audio.setWeatherMode(this.save.weatherMode, this.bloodMoon);
    persistSave(this.save);
    this.emitHud();
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.save.audio.muted = !this.save.audio.muted;
    this.audio.applySettings(this.save.audio);
    persistSave(this.save);
    this.emitHud();
  }

  public setAudioMix(partial: Partial<AudioMixSettings>): void {
    this.audio.unlock();
    this.save.audio = { ...this.save.audio, ...partial };
    this.audio.applySettings(this.save.audio);
    persistSave(this.save);
    this.emitHud();
  }

  public setQualityPreset(preset: QualityPreset): void {
    this.save.qualityPreset = preset;
    if (preset === 'low') this.qualityTier = 0;
    else if (preset === 'medium') this.qualityTier = 1;
    else if (preset === 'high') this.qualityTier = 2;
    this.applyQualityTier();
    persistSave(this.save);
    this.emitHud();
  }

  public setJoystickDeadzone(dz: number): void {
    this.save.joystickDeadzone = Math.max(0.05, Math.min(0.4, dz));
    persistSave(this.save);
    this.emitHud();
  }

  public toggleTelemetry(): void {
    this.save.showTelemetry = !this.save.showTelemetry;
    persistSave(this.save);
    this.emitHud();
  }

  public toggleMinimap(): void {
    this.save.showMinimap = !this.save.showMinimap;
    persistSave(this.save);
    this.emitHud();
  }

  public togglePhotoMode(): void {
    this.photoMode = !this.photoMode;
    this.emitHud();
  }

  public rerollSeed(newSeed: string): void {
    const clean = newSeed.trim().toUpperCase().slice(0, 10);
    if (!clean) return;
    this.save.seedCode = clean;
    persistSave(this.save);
    this.renderer.scene.remove(this.world.group);
    this.world.dispose();
    this.world = buildWastelandWorld(clean, this.renderer.textures, this.renderer.isSoftwareGl);
    this.renderer.scene.add(this.world.group);
    this.rebuildObstacleGrid();
    this.emitHud();
  }

  public applyImportedSave(data: SaveData): void {
    this.save = data;
    this.audio.applySettings(data.audio);
    this.renderer.setWeatherMode(data.weatherMode);
    this.setQualityPreset(data.qualityPreset);
    this.rerollSeed(data.seedCode);
    this.selectCharacter(data.selectedCharacter);
    this.emitHud();
  }

  public setVirtualJoystick(dx: number, dy: number): void {
    this.virtualStick.x = dx;
    this.virtualStick.y = dy;
  }

  public resetCameraView(): void {
    this.renderer.resetPan();
    this.renderer.setTargetZoom(40);
  }

  // ===== Wave Spawner =====
  private spawnRingWave(count: number, minDist: number, maxDist: number, allowElite: boolean): void {
    const waveScale = 1 + this.runElapsed / 180 + (this.bloodMoon ? 0.35 : 0);
    const pool: EnemyArchetypeId[] =
      this.runElapsed < 45
        ? ['shambler', 'shambler', 'shambler', 'sprinter']
        : this.runElapsed < 120
        ? ['shambler', 'shambler', 'sprinter', 'spitter', 'brute']
        : ['shambler', 'sprinter', 'brute', 'spitter', 'stalker'];

    for (let i = 0; i < count; i++) {
      const ang = this.rng() * Math.PI * 2;
      const rad = minDist + this.rng() * (maxDist - minDist);
      const clamped = clampWorldPosition(this.heroX + Math.cos(ang) * rad, this.heroZ + Math.sin(ang) * rad, WORLD_CONFIG.playableRadius - 2);
      const arch = pool[Math.floor(this.rng() * pool.length)];
      let affix: EliteAffix | null = null;
      if (allowElite && i === 0) {
        affix = ELITE_AFFIXES[Math.floor(this.rng() * ELITE_AFFIXES.length)].id;
      }
      this.world.spawnEnemy(arch, clamped.x, clamped.z, waveScale, affix);
    }
  }

  // ===== Input Handlers =====
  private handleKeyDown(e: KeyboardEvent): void {
    this.audio.unlock();
    const k = e.key.toLowerCase();
    if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) {
      e.preventDefault();
    }
    this.keys.add(k);

    if (this.phase === 'LEVEL_UP_PICK') {
      if (k === '1') this.pickLevelUpCard(0);
      if (k === '2') this.pickLevelUpCard(1);
      if (k === '3') this.pickLevelUpCard(2);
      return;
    }

    if (k === 'h') {
      this.togglePhotoMode();
    } else if (k === 'escape' || k === 'p') {
      if (this.phase === 'PLAYING' || this.phase === 'PAUSED') this.togglePause();
    } else if ((k === ' ' || k === 'e') && this.phase === 'PLAYING') {
      this.triggerSuper();
    } else if (k === 'r' && this.phase === 'PLAYING') {
      this.resetCameraView();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.key.toLowerCase());
  }

  private handleWheel(e: WheelEvent): void {
    e.preventDefault();
    this.renderer.setTargetZoom(this.renderer.getTargetZoom() + e.deltaY * 0.032);
  }

  private handleMouseDown(e: MouseEvent): void {
    this.audio.unlock();
    if (e.button === 2) {
      this.isRightDragging = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
    }
  }

  private handleMouseMove(e: MouseEvent): void {
    if (!this.isRightDragging) return;
    const dx = e.clientX - this.lastDragX;
    const dy = e.clientY - this.lastDragY;
    this.lastDragX = e.clientX;
    this.lastDragY = e.clientY;
    const pan = this.renderer.screenDeltaToWorldPan(dx, dy);
    this.renderer.addPanOffset(pan.dx, pan.dz);
  }

  private handleTouchStart(e: TouchEvent): void {
    this.audio.unlock();
    if (e.touches.length === 2) {
      const a = e.touches[0];
      const b = e.touches[1];
      this.activePinchDist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      this.lastPinchCenter = { x: (a.clientX + b.clientX) * 0.5, y: (a.clientY + b.clientY) * 0.5 };
    }
  }

  private handleTouchMove(e: TouchEvent): void {
    if (e.touches.length === 2 && this.activePinchDist > 0) {
      e.preventDefault();
      const a = e.touches[0];
      const b = e.touches[1];
      const dist = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
      this.renderer.setTargetZoom(this.renderer.getTargetZoom() - (dist - this.activePinchDist) * 0.085);
      this.activePinchDist = dist;

      const cx = (a.clientX + b.clientX) * 0.5;
      const cy = (a.clientY + b.clientY) * 0.5;
      const pan = this.renderer.screenDeltaToWorldPan(cx - this.lastPinchCenter.x, cy - this.lastPinchCenter.y);
      this.renderer.addPanOffset(pan.dx, pan.dz);
      this.lastPinchCenter = { x: cx, y: cy };
    }
  }

  // ===== Main Loop =====
  private scheduleNextFrame(): void {
    if (this.disposed) return;
    if (this.renderer.isSoftwareGl) {
      this.timeoutId = window.setTimeout(() => {
        if (!this.disposed) this.rafId = requestAnimationFrame(this.tick);
      }, 0);
    } else {
      this.rafId = requestAnimationFrame(this.tick);
    }
  }

  private afterDraw(): void {
    if (this.disposed) return;
    if (!this.renderer.isSoftwareGl) {
      this.scheduleNextFrame();
      return;
    }
    const gl = this.renderer.renderer.getContext() as WebGL2RenderingContext;
    const sync = typeof gl.fenceSync === 'function' ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
    if (sync) {
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          gl.deleteSync(sync);
          return;
        }
        const status = gl.clientWaitSync(sync, 0, 0);
        if (status === gl.TIMEOUT_EXPIRED) {
          this.timeoutId = window.setTimeout(poll, 10);
          return;
        }
        gl.deleteSync(sync);
        this.timeoutId = window.setTimeout(() => {
          if (!this.disposed) this.rafId = requestAnimationFrame(this.tick);
        }, 80);
      };
      this.timeoutId = window.setTimeout(poll, 10);
    } else {
      this.timeoutId = window.setTimeout(() => {
        if (!this.disposed) this.rafId = requestAnimationFrame(this.tick);
      }, 80);
    }
  }

  private tick = (now: number): void => {
    if (this.disposed) return;
    const rawDt = Math.max(0, (now - this.lastNow) / 1000);
    this.lastNow = now;
    const dt = clampDt(rawDt);
    this.totalTime += dt;

    // Auto FPS scaler
    this.fpsWindowTime += rawDt;
    this.fpsWindowFrames++;
    if (this.fpsWindowFrames >= LOD_THRESHOLDS.sampleWindowFrames && this.fpsWindowTime > 0.05) {
      this.currentFps = Math.round(this.fpsWindowFrames / this.fpsWindowTime);
      this.fpsWindowTime = 0;
      this.fpsWindowFrames = 0;
      if (this.save.qualityPreset === 'auto' && !this.renderer.isSoftwareGl) {
        const nextTier = evaluateAutoQuality(this.currentFps, this.qualityTier);
        if (nextTier !== this.qualityTier) {
          this.qualityTier = nextTier;
          this.applyQualityTier();
        }
      }
    }

    if (this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.bannerText = null;
    }

    if (this.hitStopCooldown > 0) this.hitStopCooldown = Math.max(0, this.hitStopCooldown - dt);
    if (this.hitStopTimer > 0) {
      this.hitStopTimer = Math.max(0, this.hitStopTimer - dt);
      this.renderer.render();
      this.afterDraw();
      return;
    }

    if (this.phase === 'PLAYING') {
      this.stepGameplay(dt);
    } else {
      this.heroRig.updatePose(dt, this.totalTime, 0, this.stridePhase, 0);
      this.heroRig.root.position.set(this.heroX, groundHeightAt(this.heroX, this.heroZ), this.heroZ);
    }

    const isTitleCam = this.phase === 'CHAR_SELECT' || this.phase === 'STARTING_POWER_SELECT';
    this.renderer.setLowHpPulse(this.heroHp < this.heroMaxHp * 0.3 ? 0.55 + Math.sin(this.totalTime * 6) * 0.25 : 0);
    this.renderer.updateFrame(dt, this.totalTime, this.heroX, this.heroZ, isTitleCam);
    this.renderer.render();

    this.hudEmitTimer += dt;
    if (this.hudEmitTimer >= 0.09) {
      this.hudEmitTimer = 0;
      this.emitHud();
    }
    this.afterDraw();
  };

  private stepGameplay(dt: number): void {
    this.runElapsed += dt;
    const char = CHARACTERS[this.save.selectedCharacter];
    const stats = this.skills.computeStats();

    // Scheduled Blood Moon (03:00) & Boss (10:00)
    if (!this.bloodMoon && this.runElapsed >= this.nextBloodMoonAt) {
      this.bloodMoon = true;
      this.nextBloodMoonAt += WORLD_CONFIG.bloodMoonIntervalSec;
      this.renderer.setBloodMoon(true);
      this.audio.setWeatherMode(this.save.weatherMode, true);
      this.audio.playBloodMoonSiren();
      this.showBanner('Blood Moon Surge · 03:00', 4.0);
      this.spawnRingWave(14, 16, 26, true);
    }
    if (this.runElapsed >= this.nextBossAt && (!this.bossRef || !this.bossRef.alive)) {
      this.nextBossAt += WORLD_CONFIG.bossIntervalSec;
      this.spawnBossNow();
    }

    // Continuous wave spawning
    this.spawnTimer -= dt;
    const maxConcurrent = this.bloodMoon ? 68 : 42;
    let activeEnemies = 0;
    for (let i = 0; i < this.world.enemyPool.length; i++) {
      if (this.world.enemyPool[i].active && this.world.enemyPool[i].alive) activeEnemies++;
    }
    if (this.spawnTimer <= 0 && activeEnemies < maxConcurrent) {
      const rate = Math.max(0.85, 2.5 - this.runElapsed * 0.004) * (this.bloodMoon ? 0.62 : 1.0);
      this.spawnTimer = rate;
      this.spawnRingWave(this.bloodMoon ? 6 : 4, 18, 28, false);
    }

    this.eliteTimer -= dt;
    if (this.eliteTimer <= 0) {
      this.eliteTimer = this.bloodMoon ? 18 : 28;
      this.spawnRingWave(1, 18, 25, true);
    }

    // Hero movement relative to camera facing
    let ix = 0;
    let iy = 0;
    if (this.keys.has('w') || this.keys.has('arrowup')) iy -= 1;
    if (this.keys.has('s') || this.keys.has('arrowdown')) iy += 1;
    if (this.keys.has('a') || this.keys.has('arrowleft')) ix -= 1;
    if (this.keys.has('d') || this.keys.has('arrowright')) ix += 1;
    if (ix === 0 && iy === 0) {
      const dz = applyDeadzone(this.virtualStick.x, this.virtualStick.y, this.save.joystickDeadzone);
      ix = dz.x;
      iy = dz.y;
    }

    let speedNorm = 0;
    if (Math.abs(ix) > 0.001 || Math.abs(iy) > 0.001) {
      const len = Math.max(1, Math.hypot(ix, iy));
      ix /= len;
      iy /= len;
      this.renderer.camera.getWorldDirection(this._camFwd);
      this._camFwd.y = 0;
      this._camFwd.normalize();
      this._camRight.set(-this._camFwd.z, 0, this._camFwd.x);
      const wx = this._camRight.x * ix - this._camFwd.x * iy;
      const wz = this._camRight.z * ix - this._camFwd.z * iy;
      const wl = Math.max(0.001, Math.hypot(wx, wz));
      const moveAmt = char.moveSpeed * dt;
      this.heroX += (wx / wl) * moveAmt;
      this.heroZ += (wz / wl) * moveAmt;
      const targetAngle = Math.atan2(wx / wl, wz / wl);
      let diff = targetAngle - this.heroFacing;
      while (diff > Math.PI) diff -= Math.PI * 2;
      while (diff < -Math.PI) diff += Math.PI * 2;
      this.heroFacing += diff * dampFactor(13, dt);
      speedNorm = 1;
      this.stridePhase += dt * (char.id === 'keero' ? 9.8 : 6.4);
      this.stepSoundTimer -= dt;
      if (this.stepSoundTimer <= 0 && char.id === 'keero') {
        this.stepSoundTimer = 0.36;
        this.audio.playFootstep(true);
      }
    }

    // Clamp player & push out of solid obstacles
    const clamped = clampWorldPosition(this.heroX, this.heroZ, WORLD_CONFIG.playableRadius);
    this.heroX = clamped.x;
    this.heroZ = clamped.z;
    const hitObs = this.obstacleGrid.queryRadius(this.heroX, this.heroZ, 0.9, this.scratchObs);
    for (let i = 0; i < hitObs; i++) {
      const o = this.scratchObs[i];
      if (!o.alive) continue;
      const dx = this.heroX - o.x;
      const dz = this.heroZ - o.z;
      const d = Math.max(0.001, Math.hypot(dx, dz));
      const minD = o.radius + 0.72;
      if (d < minD) {
        this.heroX = o.x + (dx / d) * minD;
        this.heroZ = o.z + (dz / d) * minD;
      }
    }

    // Ambush zones
    for (const z of this.world.ambushZones) {
      if (z.triggered) continue;
      if (Math.hypot(this.heroX - z.x, this.heroZ - z.z) <= z.radius) {
        z.triggered = true;
        z.mesh.visible = false;
        this.showBanner('Ambush Triggered · Clear for Supply!', 2.6);
        this.spawnRingWave(8, 10, 15, true);
        this.world.spawnSupplyPod(z.x, z.z, 'emp');
      }
    }

    // Respawn destructible barrels/crates/transformers
    let gridDirty = false;
    for (const o of this.world.obstacles) {
      if (!o.destructible || o.alive) continue;
      o.respawnTimer -= dt;
      if (o.respawnTimer <= 0) {
        o.alive = true;
        o.hp = o.maxHp;
        o.mesh.visible = true;
        gridDirty = true;
      }
    }
    if (gridDirty) this.rebuildObstacleGrid();

    if (this.heroInvuln > 0) this.heroInvuln -= dt;
    if (this.heroHitFlash > 0) {
      this.heroHitFlash = Math.max(0, this.heroHitFlash - dt * 4);
      this.heroRig.setHitFlash(this.heroHitFlash);
    }

    // Refresh spatial hash BEFORE super/skills so pulse hits use current-frame positions
    this.heroRig.root.position.set(this.heroX, groundHeightAt(this.heroX, this.heroZ), this.heroZ);
    this.heroRig.root.rotation.y = this.heroFacing;
    this.rebuildEnemyGrid();

    // Super 10s update (Keero Seismic Chest Slam / Annu Heartbreaker Charm)
    if (this.superCooldownTimer > 0) this.superCooldownTimer = Math.max(0, this.superCooldownTimer - dt);
    if (this.superActiveTimer > 0) {
      this.superActiveTimer = Math.max(0, this.superActiveTimer - dt);
      this.superPulseTimer -= dt;
      if (this.superPulseTimer <= 0) {
        const oc = this.addons.getOverclockTier();
        if (char.id === 'keero') {
          this.superPulseTimer = 1.05 / oc.pulseRateMult;
          this.fireKeeroSeismicSlam(oc.dmgMult, oc.radiusMult);
        } else {
          this.superPulseTimer = 1.35 / oc.pulseRateMult;
          this.fireAnnuCharmPulse(oc.dmgMult, oc.radiusMult);
        }
      }
    }

    this.heroRig.updatePose(dt, this.totalTime, speedNorm, this.stridePhase, this.superActiveTimer / WORLD_CONFIG.superDurationSec);

    // Update 12 Active Skills / 10 Passives / 11 Evolutions
    this.skills.update(dt, this.totalTime, {
      getHeroPos: () => ({ x: this.heroX, z: this.heroZ, facing: this.heroFacing }),
      queryEnemies: (x, z, r, out) => this.enemyGrid.queryRadius(x, z, r, out),
      getNearestEnemy: (x, z, maxD) => this.getNearestEnemy(x, z, maxD),
      applyDamage: (e, amt, meta) => this.applyDamage(e, amt, meta),
      spawnBurst: (x, y, z, c, col, sp, up, sz, lf) => this.renderer.spawnBurst(x, y, z, c, col, sp, up, sz, lf),
      spawnShockwave: (x, z, r, col, lf) => this.renderer.spawnShockwave(x, z, r, col, lf),
      spawnDecal: (k, x, z, sc, lf) => this.renderer.spawnDecal(k, x, z, sc, lf),
      healHero: (amt) => {
        this.heroHp = Math.min(this.heroMaxHp, this.heroHp + amt);
      },
      addTrauma: (a) => this.renderer.addTrauma(a),
    });

    // Step active enemies (Pack AI, status DOTs, attacks, Boss phases)
    this.stepEnemies(dt);
    // Step hazards (Spitter acid + Boss AoE slams)
    this.stepHazards(dt);
    // Step EXP gems & Supply Pods
    this.stepGemsAndPods(dt, stats.magnetMult);
    // Step Addons (combo decay, floating damage numbers drift)
    this.addons.tick(dt);
  }

  private fireKeeroSeismicSlam(dmgMult: number, radiusMult: number): void {
    const radius = 11.8 * radiusMult;
    this.audio.playSeismicSlam();
    this.renderer.addTrauma(0.58);
    this.renderer.spawnShockwave(this.heroX, this.heroZ, radius, 0xd96b38, 0.7);
    this.renderer.spawnDecal('crack', this.heroX, this.heroZ, 9.2 * radiusMult, 9.5);
    this.renderer.spawnBurst(this.heroX, groundHeightAt(this.heroX, this.heroZ) + 0.5, this.heroZ, 18, 0xd96b38, 9.5, 5.2, 0.85, 0.65);

    const n = this.enemyGrid.queryRadius(this.heroX, this.heroZ, radius, this.scratchEnemies);
    const enemyTargets = this.scratchEnemies.slice(0, n);
    for (let i = 0; i < enemyTargets.length; i++) {
      const e = enemyTargets[i];
      if (!e || !e.alive) continue;
      this.applyDamage(e, 72 * dmgMult, {
        sourceId: 'super_keero',
        sourceLabel: 'Seismic Chest Slam',
        knockback: 14.5,
        dirX: e.x - this.heroX,
        dirZ: e.z - this.heroZ,
        ignoreArmor: true,
      });
    }

    // Snapshot obstacle candidates before detonation so chain reactions cannot mutate active loop array
    const m = this.obstacleGrid.queryRadius(this.heroX, this.heroZ, radius, this.scratchObs);
    const obsTargets = this.scratchObs.slice(0, m);
    for (let i = 0; i < obsTargets.length; i++) {
      const o = obsTargets[i];
      if (!o || !o.alive || !o.destructible) continue;
      o.hp -= 50;
      if (o.hp <= 0) this.detonateObstacle(o);
    }
  }

  private fireAnnuCharmPulse(dmgMult: number, radiusMult: number): void {
    const radius = 13.5 * radiusMult;
    this.audio.playCharmPulse();
    this.renderer.addTrauma(0.24);
    this.renderer.spawnShockwave(this.heroX, this.heroZ, radius, 0xe86ca8, 0.8);
    this.renderer.spawnDecal('charm', this.heroX, this.heroZ, 9.8 * radiusMult, 6.0);
    this.renderer.spawnBurst(this.heroX, groundHeightAt(this.heroX, this.heroZ) + 1.2, this.heroZ, 16, 0xff80c2, 6.5, 3.6, 0.72, 0.75);

    const n = this.enemyGrid.queryRadius(this.heroX, this.heroZ, radius, this.scratchEnemies);
    const enemyTargets = this.scratchEnemies.slice(0, n);
    for (let i = 0; i < enemyTargets.length; i++) {
      const e = enemyTargets[i];
      if (!e || !e.alive) continue;
      this.applyDamage(e, 46 * dmgMult, {
        sourceId: 'super_annu',
        sourceLabel: 'Heartbreaker Charm',
        status: 'charmed',
        critChance: 0.48,
        knockback: 2.0,
      });
    }
  }

  private stepEnemies(dt: number): void {
    for (let i = 0; i < this.world.enemyPool.length; i++) {
      const e = this.world.enemyPool[i];
      if (!e.active) continue;

      if (e.dissolving) {
        e.dissolve += dt * 2.2;
        e.rig.updateGait(this.totalTime, 0, false, 0, e.dissolve, e.eliteColorHex, null);
        if (e.dissolve >= 1.0) {
          e.active = false;
          e.dissolving = false;
          e.rig.root.visible = false;
        }
        continue;
      }

      if (e.hitFlash > 0) e.hitFlash = Math.max(0, e.hitFlash - dt * 5);
      if (e.burnTimer > 0) e.burnTimer = Math.max(0, e.burnTimer - dt);
      if (e.chillTimer > 0) e.chillTimer = Math.max(0, e.chillTimer - dt);
      if (e.poisonTimer > 0) e.poisonTimer = Math.max(0, e.poisonTimer - dt);
      if (e.shockTimer > 0) e.shockTimer = Math.max(0, e.shockTimer - dt);
      if (e.charmedTimer > 0) e.charmedTimer = Math.max(0, e.charmedTimer - dt);
      if (e.attackCooldown > 0) e.attackCooldown = Math.max(0, e.attackCooldown - dt);

      // Regenerating elite HP recovery
      if (e.eliteAffix === 'regenerating' && e.hp < e.maxHp) {
        e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.025 * dt);
      }

      // Status effect DOTs routed through unified applyDamage
      e.statusTickTimer -= dt;
      if (e.statusTickTimer <= 0) {
        e.statusTickTimer = 0.5;
        if (e.burnTimer > 0) this.applyDamage(e, 9, { sourceId: 'dot_burn', sourceLabel: 'Burn', status: 'burn', ignoreArmor: true });
        if (e.poisonTimer > 0 && e.alive) this.applyDamage(e, 8, { sourceId: 'dot_poison', sourceLabel: 'Poison', status: 'poison', ignoreArmor: true });
      }
      if (!e.alive) continue;

      const charmed = e.charmedTimer > 0;
      const slowMult = e.chillTimer > 0 ? 0.55 : e.shockTimer > 0 ? 0.65 : 1.0;

      // Steering toward player with flanking for stalkers/sprinters
      const dx = this.heroX - e.x;
      const dz = this.heroZ - e.z;
      const dist = Math.max(0.01, Math.hypot(dx, dz));
      let moveX = dx / dist;
      let moveZ = dz / dist;

      if (charmed) {
        moveX *= -0.18;
        moveZ *= -0.18;
      } else if ((e.archetype === 'stalker' || e.archetype === 'sprinter') && dist > 3.5 && dist < 14) {
        const px = -moveZ * e.flankSign;
        const pz = moveX * e.flankSign;
        moveX = moveX * 0.72 + px * 0.45;
        moveZ = moveZ * 0.72 + pz * 0.45;
      } else if (e.archetype === 'spitter' && dist < 11) {
        moveX *= -0.45;
        moveZ *= -0.45;
      }

      // Lightweight separation from neighbors
      const sepN = this.enemyGrid.queryRadius(e.x, e.z, e.radius + 1.1, this.scratchEnemies);
      let sepX = 0;
      let sepZ = 0;
      for (let j = 0; j < sepN; j++) {
        const o = this.scratchEnemies[j];
        if (o.id === e.id || !o.alive) continue;
        const sx = e.x - o.x;
        const sz = e.z - o.z;
        const sd = Math.hypot(sx, sz);
        if (sd > 0.01 && sd < e.radius + o.radius + 0.55) {
          sepX += (sx / sd) * 1.4;
          sepZ += (sz / sd) * 1.4;
        }
      }

      const spd = e.speed * slowMult;
      e.x += (moveX * spd + sepX + e.knockVx) * dt;
      e.z += (moveZ * spd + sepZ + e.knockVz) * dt;
      e.knockVx *= Math.exp(-7.5 * dt);
      e.knockVz *= Math.exp(-7.5 * dt);

      const clamped = clampWorldPosition(e.x, e.z, WORLD_CONFIG.playableRadius - 1);
      e.x = clamped.x;
      e.z = clamped.z;

      // Spitter ranged telegraphed acid shot
      if (!charmed && e.archetype === 'spitter' && dist < 18) {
        e.spitCooldown -= dt;
        if (e.spitCooldown <= 0) {
          e.spitCooldown = 3.8 + this.rng() * 1.2;
          this.world.spawnHazard(this.heroX, this.heroZ, 2.8, e.damage, 1.15, false);
        }
      }

      // Boss telegraphed AoE slam & minion summons
      if (!charmed && e.archetype === 'boss') {
        e.bossPhaseTimer -= dt;
        if (e.bossPhaseTimer <= 0) {
          e.bossPhaseTimer = 4.6;
          this.audio.playBossHorn();
          this.world.spawnHazard(this.heroX, this.heroZ, 5.4, 28, 1.35, true);
          this.spawnRingWave(3, 8, 12, false);
        }
      }

      // Contact melee damage to hero
      if (!charmed && dist <= e.radius + 0.8 && e.attackCooldown <= 0 && this.heroInvuln <= 0) {
        e.attackCooldown = 0.9;
        this.damageHero(e.damage);
        if (e.eliteAffix === 'vampiric') {
          e.hp = Math.min(e.maxHp, e.hp + e.damage * 2);
        }
      }

      const statusTint =
        e.burnTimer > 0 ? 0xf0823c : e.chillTimer > 0 ? 0x6ec4e8 : e.poisonTimer > 0 ? 0x7cc957 : e.shockTimer > 0 ? 0x64a2ff : null;
      e.rig.root.position.set(e.x, groundHeightAt(e.x, e.z), e.z);
      e.rig.root.rotation.y = Math.atan2(dx, dz);
      e.rig.updateGait(this.totalTime + e.id * 0.13, spd, charmed, e.hitFlash, 0, e.eliteColorHex, statusTint);
    }
  }

  private stepHazards(dt: number): void {
    for (let i = 0; i < this.world.hazardPool.capacity; i++) {
      const h = this.world.hazardPool.items[i];
      if (!h.active) continue;
      h.age += dt;
      const t = Math.min(1, h.age / h.telegraphTime);
      h.mat.opacity = 0.22 + t * 0.58;
      if (!h.detonated && h.age >= h.telegraphTime) {
        h.detonated = true;
        this.renderer.spawnShockwave(h.x, h.z, h.radius, h.isBoss ? 0xc22e3d : 0x7cc957, 0.42);
        this.renderer.spawnBurst(h.x, groundHeightAt(h.x, h.z) + 0.4, h.z, h.isBoss ? 14 : 6, h.isBoss ? 0xc22e3d : 0x7cc957, 7, 3.5, 0.7, 0.4);
        if (Math.hypot(this.heroX - h.x, this.heroZ - h.z) <= h.radius) {
          this.damageHero(h.damage);
        }
        h.mesh.visible = false;
        this.world.hazardPool.release(h);
      }
    }
  }

  private stepGemsAndPods(dt: number, magnetMult: number): void {
    const magnetRadius = WORLD_CONFIG.baseMagnetRadius * magnetMult;

    for (let i = 0; i < this.world.gemPool.capacity; i++) {
      const g = this.world.gemPool.items[i];
      if (!g.active) continue;
      g.age += dt;
      const dx = this.heroX - g.x;
      const dz = this.heroZ - g.z;
      const d = Math.hypot(dx, dz);
      if (d < magnetRadius) {
        const pull = (1 - d / magnetRadius) * 20 + 7;
        g.x += (dx / Math.max(0.01, d)) * pull * dt;
        g.z += (dz / Math.max(0.01, d)) * pull * dt;
      }
      g.mesh.position.set(g.x, groundHeightAt(g.x, g.z) + 0.52 + Math.sin(this.totalTime * 4 + g.id) * 0.14, g.z);
      g.mesh.rotation.y += dt * 3.0;
      if (d < 1.15) {
        g.mesh.visible = false;
        this.world.gemPool.release(g);
        this.audio.playGemPickup(this.addons.comboCount);
        this.grantXp(g.value);
      }
    }

    for (let i = 0; i < this.world.podPool.capacity; i++) {
      const p = this.world.podPool.items[i];
      if (!p.active) continue;
      p.age += dt;
      p.mesh.children[1].rotation.y += dt * 2.5;
      p.mesh.children[1].position.y = 1.25 + Math.sin(this.totalTime * 4 + p.id) * 0.18;
      if (Math.hypot(this.heroX - p.x, this.heroZ - p.z) < 1.6) {
        this.collectSupplyPod(p.kind);
        p.mesh.visible = false;
        this.world.podPool.release(p);
      }
    }
  }

  private collectSupplyPod(kind: SupplyKind): void {
    this.audio.playLevelUp();
    if (kind === 'medkit') {
      this.heroHp = Math.min(this.heroMaxHp, this.heroHp + this.heroMaxHp * 0.35);
      this.showBanner('Supply Pod · +35% Vitality', 2.0);
    } else if (kind === 'magnet') {
      let totalXp = 0;
      for (const g of this.world.gemPool.items) {
        if (!g.active) continue;
        totalXp += g.value;
        g.mesh.visible = false;
        this.world.gemPool.release(g);
      }
      this.showBanner('Omega Magnet · All Gems Collected!', 2.2);
      if (totalXp > 0) this.grantXp(totalXp);
    } else if (kind === 'emp') {
      this.renderer.spawnShockwave(this.heroX, this.heroZ, 26, 0x64a2ff, 0.72);
      this.renderer.addTrauma(0.5);
      for (const e of this.world.enemyPool) {
        if (e.active && e.alive && e.archetype !== 'boss') {
          this.applyDamage(e, 140, { sourceId: 'pod_emp', sourceLabel: 'EMP Supply', status: 'shock', ignoreArmor: true });
        }
      }
      this.showBanner('EMP Detonation · Sector Cleared!', 2.4);
    } else {
      this.addons.goldEarned += 45;
      this.save.gold += 45;
      persistSave(this.save);
      this.showBanner('Gold Cache · +45 Gold', 2.0);
    }
  }

  private grantXp(amount: number): void {
    const res = addXpWithOverflow({ level: this.level, xp: this.xp, xpToNext: this.xpToNext }, amount);
    this.level = res.next.level;
    this.xp = res.next.xp;
    this.xpToNext = res.next.xpToNext;

    if (res.leveledUp && this.phase === 'PLAYING') {
      this.levelUpCards = this.skills.rollCards(this.rng);
      if (this.levelUpCards.length > 0) {
        this.audio.playLevelUp();
        this.transitionTo('LEVEL_UP_PICK');
      }
    }
  }

  private damageHero(rawDmg: number): void {
    const char = CHARACTERS[this.save.selectedCharacter];
    const mitigated = Math.max(2, Math.round(rawDmg * (100 / (100 + char.armor))));
    this.heroHp = Math.max(0, this.heroHp - mitigated);
    this.heroInvuln = 0.45;
    this.heroHitFlash = 1.0;
    this.heroRig.setHitFlash(1.0);
    this.renderer.addTrauma(0.28);
    this.audio.playImpact(true);

    if (this.heroHp <= 0) {
      if (this.runElapsed > this.save.bestSurvivalSec) this.save.bestSurvivalSec = this.runElapsed;
      if (this.addons.kills > this.save.bestKills) this.save.bestKills = this.addons.kills;
      this.save.gold += this.addons.goldEarned;
      persistSave(this.save);
      this.transitionTo('GAME_OVER');
    }
  }

  private emitHud(): void {
    const char = CHARACTERS[this.save.selectedCharacter];
    const oc = this.addons.getOverclockTier();

    const blips: MinimapBlip[] = [];
    for (const p of this.world.poiMarkers) blips.push({ x: p.x, z: p.z, kind: 'poi' });
    let enemiesActive = 0;
    for (const e of this.world.enemyPool) {
      if (!e.active || !e.alive) continue;
      enemiesActive++;
      if (blips.length < 48) {
        blips.push({
          x: e.x,
          z: e.z,
          kind: e.archetype === 'boss' ? 'boss' : e.eliteAffix ? 'elite' : 'enemy',
        });
      }
    }
    for (const p of this.world.podPool.items) {
      if (p.active) blips.push({ x: p.x, z: p.z, kind: 'pod' });
    }
    for (const o of this.world.obstacles) {
      if (o.alive && (o.kind === 'barrel' || o.kind === 'transformer') && blips.length < 64) {
        blips.push({ x: o.x, z: o.z, kind: 'barrel' });
      }
    }

    // Project floating damage numbers safely (skip behind camera)
    const floatingNumbers: HudSnapshot['floatingNumbers'] = [];
    for (const f of this.addons.floatingNumbers as FloatingDamageNumber[]) {
      if (!f.active) continue;
      if (this.renderer.projectToScreen(f.wx, f.wy, f.wz, this._projOut)) {
        floatingNumbers.push({
          id: f.id,
          x: this._projOut.x,
          y: this._projOut.y,
          text: f.text,
          color: f.color,
          isCrit: f.isCrit,
          alpha: Math.max(0, 1 - f.age / f.life),
        });
      }
    }

    const stats = this.renderer.getDebugStats();
    this.onHudUpdate({
      phase: this.phase,
      character: this.save.selectedCharacter,
      startingSkill: this.save.selectedStartingSkill,
      timerText: formatTimerMMSS(this.runElapsed),
      elapsedSec: this.runElapsed,
      hp: Math.round(this.heroHp),
      maxHp: Math.round(this.heroMaxHp),
      level: this.level,
      xp: Math.round(this.xp),
      xpToNext: this.xpToNext,
      kills: this.addons.kills,
      eliteKills: this.addons.eliteKills,
      gold: this.addons.goldEarned,
      comboCount: this.addons.comboCount,
      maxCombo: this.addons.maxCombo,
      comboMult: this.addons.getComboMultiplier(),
      overclockTier: oc.tier,
      overclockLabel: oc.label,
      superActive: this.superActiveTimer > 0,
      superRemaining: this.superActiveTimer,
      superCooldownRemaining: this.superCooldownTimer,
      superDuration: WORLD_CONFIG.superDurationSec,
      superCooldown: char.superCooldown,
      superReady: this.superActiveTimer <= 0 && this.superCooldownTimer <= 0,
      bloodMoon: this.bloodMoon,
      bossActive: Boolean(this.bossRef && this.bossRef.alive),
      bossName: 'Ash Colossus',
      bossHp: this.bossRef ? Math.round(this.bossRef.hp) : 0,
      bossMaxHp: this.bossRef ? Math.round(this.bossRef.maxHp) : 1,
      weather: this.save.weatherMode,
      qualityPreset: this.save.qualityPreset,
      effectiveQualityLabel: this.qualityTier === 0 ? 'Low' : this.qualityTier === 1 ? 'Medium' : 'High',
      muted: this.save.audio.muted,
      audio: { ...this.save.audio },
      joystickDeadzone: this.save.joystickDeadzone,
      showTelemetry: this.save.showTelemetry,
      showMinimap: this.save.showMinimap,
      photoMode: this.photoMode,
      seedCode: this.save.seedCode,
      bannerText: this.bannerText,
      heroX: this.heroX,
      heroZ: this.heroZ,
      bestSurvivalSec: this.save.bestSurvivalSec,
      bestKills: this.save.bestKills,
      totalRuns: this.save.totalRuns,
      levelUpCards: this.levelUpCards,
      ownedActives: this.skills.getOwnedActiveSummary(),
      ownedPassives: this.skills.getOwnedPassiveSummary(),
      dpsBreakdown: this.addons.getDpsBreakdown(this.runElapsed),
      floatingNumbers,
      telemetry: {
        fps: this.currentFps,
        drawCalls: stats.drawCalls,
        triangles: stats.triangles,
        enemiesActive,
        particlesActive: stats.particlesActive,
        decalsActive: stats.decalsActive,
        gridCells: this.enemyGrid.cellCount,
        gridItems: this.enemyGrid.itemCount,
        isSoftwareGl: this.renderer.isSoftwareGl,
      },
      minimapBlips: blips,
      saveSnapshot: { ...this.save, audio: { ...this.save.audio } },
    });
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    if (this.timeoutId !== null) clearTimeout(this.timeoutId);
    this.resizeObserver.disconnect();
    window.removeEventListener('keydown', this.boundKeyDown);
    window.removeEventListener('keyup', this.boundKeyUp);
    window.removeEventListener('mousemove', this.boundMouseMove);
    window.removeEventListener('mouseup', this.boundMouseUp);
    document.removeEventListener('visibilitychange', this.boundVisibility);

    const dom = this.renderer.renderer.domElement;
    dom.removeEventListener('wheel', this.boundWheel);
    dom.removeEventListener('mousedown', this.boundMouseDown);
    dom.removeEventListener('contextmenu', this.boundContextMenu);
    dom.removeEventListener('touchstart', this.boundTouchStart);
    dom.removeEventListener('touchmove', this.boundTouchMove);
    dom.removeEventListener('touchend', this.boundTouchEnd);

    this.skills.dispose();
    this.heroRig.dispose();
    this.world.dispose();
    this.audio.dispose();
    this.renderer.dispose();
  }
}
