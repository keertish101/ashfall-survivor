/**
 * Complete Lonely Survivor Skill Runtime:
 * - All 12 Active Skills with distinct 3D pooled visuals & combat behaviors
 * - All 10 Passive Stat Modifiers
 * - All 11 Weapon Evolutions (synergies unlocking evolved forms)
 * 100% of damage routes strictly through the caller-supplied applyDamage() callback.
 */
import * as THREE from 'three';
import {
  ACTIVE_SKILLS,
  EVOLUTIONS,
  PASSIVE_SKILLS,
  POOL_CAPS,
  type EvolutionConfig,
} from './config';
import { ObjectPool } from './pool';
import {
  groundHeightAt,
  rollLevelUpCards,
  type DamageMeta,
  type SkillInventorySnapshot,
  type UpgradeCardOption,
} from './rules';
import type { EnemyEntity } from './entities';

export interface DerivedStats {
  damageMult: number;
  cooldownMult: number;
  rangeMult: number;
  durationMult: number;
  extraCount: number;
  maxHpMult: number;
  regenPerSec: number;
  magnetMult: number;
  forceMult: number;
  critBonus: number;
}

type ProjectileKind =
  | 'boomerang'
  | 'icicle'
  | 'tornado'
  | 'ball_lightning'
  | 'meteorite'
  | 'toxic_swamp'
  | 'whistling_arrow'
  | 'flame_bird'
  | 'frost_bird';

interface SkillProjectile {
  active: boolean;
  kind: ProjectileKind;
  sourceId: string;
  sourceLabel: string;
  evolved: boolean;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  startX: number;
  startZ: number;
  radius: number;
  damage: number;
  knockback: number;
  age: number;
  life: number;
  tickTimer: number;
  angle: number;
  speed: number;
  orbitRadius: number;
  pierceLeft: number;
  status?: 'burn' | 'chill' | 'poison' | 'shock';
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  hitIds: Set<number>;
}

interface BeamSegment {
  active: boolean;
  age: number;
  life: number;
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
}

export interface SkillsHostCallbacks {
  getHeroPos: () => { x: number; z: number; facing: number };
  queryEnemies: (x: number, z: number, radius: number, out: EnemyEntity[]) => number;
  getNearestEnemy: (x: number, z: number, maxDist: number) => EnemyEntity | null;
  applyDamage: (enemy: EnemyEntity, rawAmount: number, meta: DamageMeta) => void;
  spawnBurst: (x: number, y: number, z: number, count: number, colorHex: number, speed?: number, up?: number, size?: number, life?: number) => void;
  spawnShockwave: (x: number, z: number, maxRadius: number, colorHex: number, life?: number) => void;
  spawnDecal: (kind: 'crack' | 'scorch' | 'charm' | 'toxic' | 'frost', x: number, z: number, scale?: number, life?: number) => void;
  healHero: (amount: number) => void;
  addTrauma: (amount: number) => void;
}

const ACTIVE_MAP = new Map(ACTIVE_SKILLS.map((a) => [a.id, a]));
const PASSIVE_MAP = new Map(PASSIVE_SKILLS.map((p) => [p.id, p]));
const EVO_MAP = new Map(EVOLUTIONS.map((e) => [e.id, e]));
const EVO_BY_ACTIVE = new Map(EVOLUTIONS.map((e) => [e.activeId, e]));

export class SkillsManager {
  public readonly actives: Record<string, number> = {};
  public readonly passives: Record<string, number> = {};
  public readonly evolutions = new Set<string>();
  public readonly group = new THREE.Group();

  private readonly cooldowns = new Map<string, number>();
  private readonly projPool: ObjectPool<SkillProjectile>;
  private readonly beams: BeamSegment[] = [];
  private readonly sharedGeos: Record<ProjectileKind, THREE.BufferGeometry>;
  private readonly beamGeo: THREE.BoxGeometry;
  private readonly scratchEnemies: EnemyEntity[] = [];

  constructor() {
    const bladeShape = new THREE.Shape();
    bladeShape.moveTo(-0.78, -0.18);
    bladeShape.quadraticCurveTo(0, 0.68, 0.78, -0.18);
    bladeShape.quadraticCurveTo(0, 0.22, -0.78, -0.18);
    const bladeGeo = new THREE.ExtrudeGeometry(bladeShape, { depth: 0.07, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.02, bevelSegments: 1 });
    bladeGeo.center();
    bladeGeo.rotateX(Math.PI / 2);

    this.sharedGeos = {
      boomerang: bladeGeo,
      icicle: new THREE.ConeGeometry(0.24, 1.35, 6),
      tornado: new THREE.CylinderGeometry(1.15, 0.35, 3.2, 12, 1, true),
      ball_lightning: new THREE.IcosahedronGeometry(0.45, 1),
      meteorite: new THREE.DodecahedronGeometry(0.75, 0),
      toxic_swamp: new THREE.CircleGeometry(2.6, 20),
      whistling_arrow: new THREE.ConeGeometry(0.16, 1.25, 5),
      flame_bird: new THREE.OctahedronGeometry(0.46, 0),
      frost_bird: new THREE.OctahedronGeometry(0.44, 0),
    };
    this.sharedGeos.icicle.rotateX(Math.PI / 2);
    this.sharedGeos.toxic_swamp.rotateX(-Math.PI / 2);
    this.sharedGeos.whistling_arrow.rotateX(Math.PI / 2);

    this.beamGeo = new THREE.BoxGeometry(0.26, 0.16, 1.0);
    this.beamGeo.translate(0, 0, 0.5);

    this.projPool = new ObjectPool<SkillProjectile>(POOL_CAPS.projectiles, () => {
      const mat = new THREE.MeshBasicMaterial({
        color: 0xffffff,
        transparent: true,
        opacity: 0.92,
        side: THREE.DoubleSide,
      });
      const mesh = new THREE.Mesh(this.sharedGeos.boomerang, mat);
      mesh.visible = false;
      this.group.add(mesh);
      return {
        active: false,
        kind: 'boomerang',
        sourceId: 'boomerang',
        sourceLabel: 'Boomerang',
        evolved: false,
        x: 0,
        y: 1.1,
        z: 0,
        vx: 0,
        vy: 0,
        vz: 0,
        startX: 0,
        startZ: 0,
        radius: 0.9,
        damage: 20,
        knockback: 4,
        age: 0,
        life: 1,
        tickTimer: 0,
        angle: 0,
        speed: 14,
        orbitRadius: 5,
        pierceLeft: 2,
        mesh,
        mat,
        hitIds: new Set<number>(),
      };
    });

    for (let i = 0; i < 18; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: 0x8cc5ff,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.beamGeo, mat);
      mesh.visible = false;
      this.group.add(mesh);
      this.beams.push({ active: false, age: 0, life: 0.22, mesh, mat });
    }
  }

  public reset(startingActiveId: string): void {
    for (const k of Object.keys(this.actives)) delete this.actives[k];
    for (const k of Object.keys(this.passives)) delete this.passives[k];
    this.evolutions.clear();
    this.cooldowns.clear();

    const startId = ACTIVE_MAP.has(startingActiveId) ? startingActiveId : 'boomerang';
    this.actives[startId] = 1;
    this.cooldowns.set(startId, 0.25);

    for (const p of this.projPool.items) {
      p.active = false;
      p.mesh.visible = false;
      p.hitIds.clear();
    }
    this.projPool.clear();
    for (const b of this.beams) {
      b.active = false;
      b.mesh.visible = false;
    }
  }

  public getInventorySnapshot(): SkillInventorySnapshot {
    return {
      actives: { ...this.actives },
      passives: { ...this.passives },
      evolutions: Array.from(this.evolutions),
    };
  }

  public rollCards(rng: () => number): UpgradeCardOption[] {
    return rollLevelUpCards(this.getInventorySnapshot(), rng);
  }

  public applyCard(card: UpgradeCardOption): void {
    if (card.kind === 'evolution') {
      this.evolutions.add(card.id);
      const evo = EVO_MAP.get(card.id);
      if (evo) {
        this.cooldowns.set(evo.activeId, 0.1);
      }
      return;
    }
    if (card.kind === 'active') {
      const next = (this.actives[card.id] ?? 0) + 1;
      const cfg = ACTIVE_MAP.get(card.id);
      this.actives[card.id] = cfg ? Math.min(cfg.maxLevel, next) : next;
      if (!this.cooldowns.has(card.id)) this.cooldowns.set(card.id, 0.2);
      return;
    }
    const next = (this.passives[card.id] ?? 0) + 1;
    const cfg = PASSIVE_MAP.get(card.id);
    this.passives[card.id] = cfg ? Math.min(cfg.maxLevel, next) : next;
  }

  public computeStats(): DerivedStats {
    const lv = (id: string) => this.passives[id] ?? 0;
    return {
      damageMult: 1 + lv('attack_inc') * 0.14,
      cooldownMult: Math.max(0.42, 1 - lv('smart_mind') * 0.09),
      rangeMult: 1 + lv('range_ext') * 0.14,
      durationMult: 1 + lv('lasting_mana') * 0.16,
      extraCount: lv('multi_cast'),
      maxHpMult: 1 + lv('robust_health') * 0.2,
      regenPerSec: lv('heal_magic') * 1.2,
      magnetMult: 1 + lv('magnetic_force') * 0.3,
      forceMult: 1 + lv('powerful_launch') * 0.16,
      critBonus: lv('weakness_strike') * 0.08,
    };
  }

  public getOwnedActiveSummary(): Array<{ id: string; name: string; level: number; color: string; evolved: boolean; evolutionName?: string }> {
    const list: Array<{ id: string; name: string; level: number; color: string; evolved: boolean; evolutionName?: string }> = [];
    for (const cfg of ACTIVE_SKILLS) {
      const level = this.actives[cfg.id] ?? 0;
      if (level <= 0) continue;
      const evo = EVO_BY_ACTIVE.get(cfg.id);
      const isEvo = evo ? this.evolutions.has(evo.id) : false;
      list.push({
        id: cfg.id,
        name: isEvo && evo ? evo.name : cfg.name,
        level,
        color: isEvo && evo ? evo.color : cfg.color,
        evolved: isEvo,
        evolutionName: isEvo && evo ? evo.name : undefined,
      });
    }
    return list;
  }

  public getOwnedPassiveSummary(): Array<{ id: string; name: string; level: number; color: string }> {
    return PASSIVE_SKILLS.filter((p) => (this.passives[p.id] ?? 0) > 0).map((p) => ({
      id: p.id,
      name: p.name,
      level: this.passives[p.id],
      color: p.color,
    }));
  }

  private getEvolutionForActive(activeId: string): EvolutionConfig | null {
    const evo = EVO_BY_ACTIVE.get(activeId);
    if (!evo) return null;
    return this.evolutions.has(evo.id) ? evo : null;
  }

  private spawnBeam(x1: number, y1: number, z1: number, x2: number, y2: number, z2: number, colorHex: number, width = 1.0, life = 0.22): void {
    for (const b of this.beams) {
      if (b.active) continue;
      b.active = true;
      b.age = 0;
      b.life = life;
      b.mat.color.setHex(colorHex);
      b.mat.opacity = 0.92;
      const dx = x2 - x1;
      const dy = y2 - y1;
      const dz = z2 - z1;
      const len = Math.max(0.2, Math.hypot(dx, dy, dz));
      b.mesh.position.set(x1, y1, z1);
      b.mesh.lookAt(x2, y2, z2);
      b.mesh.scale.set(width, width, len);
      b.mesh.visible = true;
      return;
    }
  }

  private acquireProj(kind: ProjectileKind, colorHex: number): SkillProjectile | null {
    const p = this.projPool.acquire(true);
    if (!p) return null;
    p.kind = kind;
    p.mesh.geometry = this.sharedGeos[kind];
    p.mat.color.setHex(colorHex);
    p.mat.opacity = kind === 'toxic_swamp' ? 0.56 : kind === 'tornado' ? 0.62 : 0.95;
    p.hitIds.clear();
    p.age = 0;
    p.tickTimer = 0;
    p.status = undefined;
    p.mesh.visible = true;
    return p;
  }

  public update(dt: number, elapsed: number, host: SkillsHostCallbacks): void {
    const stats = this.computeStats();
    const hero = host.getHeroPos();

    if (stats.regenPerSec > 0) {
      host.healHero(stats.regenPerSec * dt);
    }

    // 1. Trigger active skills on cooldown
    for (const cfg of ACTIVE_SKILLS) {
      const level = this.actives[cfg.id] ?? 0;
      if (level <= 0) continue;

      const evo = this.getEvolutionForActive(cfg.id);
      const nextCd = (this.cooldowns.get(cfg.id) ?? 0) - dt;
      if (nextCd > 0) {
        this.cooldowns.set(cfg.id, nextCd);
        continue;
      }

      const cd = Math.max(0.26, cfg.cooldown * stats.cooldownMult * (evo ? evo.cooldownMult : 1) * (1 - (level - 1) * 0.06));
      this.cooldowns.set(cfg.id, cd);
      this.fireSkill(cfg.id, level, evo, stats, hero, host);
    }

    // 2. Step pooled projectiles & route hits through unified host.applyDamage()
    for (let i = 0; i < this.projPool.capacity; i++) {
      const p = this.projPool.items[i];
      if (!p.active) continue;
      p.age += dt;
      if (p.age >= p.life) {
        if (p.kind === 'meteorite') {
          this.detonateMeteor(p, host, stats);
        }
        p.mesh.visible = false;
        this.projPool.release(p);
        continue;
      }

      if (p.kind === 'boomerang') {
        const half = p.life * 0.45;
        if (p.age < half) {
          p.x += p.vx * dt;
          p.z += p.vz * dt;
        } else {
          const dx = hero.x - p.x;
          const dz = hero.z - p.z;
          const d = Math.max(0.01, Math.hypot(dx, dz));
          p.x += (dx / d) * p.speed * 1.25 * dt;
          p.z += (dz / d) * p.speed * 1.25 * dt;
          if (d < 1.1 && p.age > half + 0.15) {
            p.mesh.visible = false;
            this.projPool.release(p);
            continue;
          }
        }
        p.mesh.rotation.z += dt * 16;
        p.y = groundHeightAt(p.x, p.z) + 1.15;
        this.hitRadiusOnce(p, host, stats, false);
      } else if (p.kind === 'icicle') {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y = groundHeightAt(p.x, p.z) + 1.15;
        const hits = this.hitRadiusOnce(p, host, stats, true);
        if (hits > 0 && p.evolved) {
          host.spawnShockwave(p.x, p.z, 3.6, 0x8ce0ff, 0.28);
          host.spawnBurst(p.x, p.y, p.z, 8, 0x8ce0ff, 6.5, 2.5, 0.65, 0.35);
          this.splashArea(p.x, p.z, 3.6, p.damage * 0.65, p.sourceId, p.sourceLabel, 'chill', host, stats);
        }
        if (p.pierceLeft <= 0) {
          p.mesh.visible = false;
          this.projPool.release(p);
          continue;
        }
      } else if (p.kind === 'tornado') {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y = groundHeightAt(p.x, p.z) + 1.5;
        p.mesh.rotation.y += dt * 9.0;
        p.tickTimer -= dt;
        if (p.tickTimer <= 0) {
          p.tickTimer = 0.28;
          const n = host.queryEnemies(p.x, p.z, p.radius, this.scratchEnemies);
          for (let j = 0; j < n; j++) {
            const e = this.scratchEnemies[j];
            if (!e.alive) continue;
            // Gently pull inward when Hurricane evolved
            if (p.evolved) {
              e.x += (p.x - e.x) * 0.22;
              e.z += (p.z - e.z) * 0.22;
            }
            host.applyDamage(e, p.damage, {
              sourceId: p.sourceId,
              sourceLabel: p.sourceLabel,
              critChance: stats.critBonus + 0.1,
              knockback: p.evolved ? 0.5 : 2.2,
              dirX: p.x - e.x,
              dirZ: p.z - e.z,
            });
          }
        }
      } else if (p.kind === 'ball_lightning') {
        p.angle += p.speed * dt;
        p.x = hero.x + Math.cos(p.angle) * p.orbitRadius;
        p.z = hero.z + Math.sin(p.angle) * p.orbitRadius;
        p.y = groundHeightAt(p.x, p.z) + 1.35 + Math.sin(elapsed * 8 + p.angle) * 0.22;
        p.tickTimer -= dt;
        if (p.tickTimer <= 0) {
          p.tickTimer = 0.24;
          const n = host.queryEnemies(p.x, p.z, p.radius, this.scratchEnemies);
          for (let j = 0; j < n; j++) {
            const e = this.scratchEnemies[j];
            if (!e.alive) continue;
            host.applyDamage(e, p.damage, {
              sourceId: p.sourceId,
              sourceLabel: p.sourceLabel,
              critChance: stats.critBonus + 0.14,
              status: 'shock',
              knockback: p.knockback,
              dirX: e.x - p.x,
              dirZ: e.z - p.z,
            });
            host.spawnBurst(e.x, p.y, e.z, 3, 0x64a2ff, 4.5, 2.0, 0.45, 0.22);
          }
        }
      } else if (p.kind === 'meteorite') {
        const t = p.age / p.life;
        p.y = 22 * (1 - t) + groundHeightAt(p.x, p.z) + 0.4;
        p.mesh.rotation.x += dt * 4;
        p.mesh.rotation.z += dt * 3;
      } else if (p.kind === 'toxic_swamp') {
        p.y = groundHeightAt(p.x, p.z) + 0.08;
        p.tickTimer -= dt;
        if (p.tickTimer <= 0) {
          p.tickTimer = 0.42;
          const n = host.queryEnemies(p.x, p.z, p.radius, this.scratchEnemies);
          for (let j = 0; j < n; j++) {
            const e = this.scratchEnemies[j];
            if (!e.alive) continue;
            if (p.evolved) {
              e.x += (p.x - e.x) * 0.12;
              e.z += (p.z - e.z) * 0.12;
            }
            host.applyDamage(e, p.damage, {
              sourceId: p.sourceId,
              sourceLabel: p.sourceLabel,
              critChance: stats.critBonus + 0.05,
              status: 'poison',
              knockback: 0,
            });
          }
        }
      } else if (p.kind === 'whistling_arrow' || p.kind === 'flame_bird' || p.kind === 'frost_bird') {
        const target = host.getNearestEnemy(p.x, p.z, 18);
        if (target && target.alive) {
          const dx = target.x - p.x;
          const dz = target.z - p.z;
          const d = Math.max(0.01, Math.hypot(dx, dz));
          const steer = p.kind === 'whistling_arrow' ? 9.5 : 6.2;
          p.vx += ((dx / d) * p.speed - p.vx) * Math.min(1, dt * steer);
          p.vz += ((dz / d) * p.speed - p.vz) * Math.min(1, dt * steer);
        }
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.y = groundHeightAt(p.x, p.z) + (p.kind === 'whistling_arrow' ? 1.2 : 1.7 + Math.sin(elapsed * 9 + p.angle) * 0.35);
        p.mesh.lookAt(p.x + p.vx, p.y, p.z + p.vz);
        const hits = this.hitRadiusOnce(p, host, stats, p.kind === 'whistling_arrow');
        if (hits > 0 && (p.kind === 'flame_bird' || p.kind === 'frost_bird')) {
          p.tickTimer = 0.25;
        }
        if (p.pierceLeft <= 0) {
          p.mesh.visible = false;
          this.projPool.release(p);
          continue;
        }
      }

      p.mesh.position.set(p.x, p.y, p.z);
    }

    // 3. Fade laser & lightning beams
    for (const b of this.beams) {
      if (!b.active) continue;
      b.age += dt;
      if (b.age >= b.life) {
        b.active = false;
        b.mesh.visible = false;
        continue;
      }
      b.mat.opacity = (1 - b.age / b.life) * 0.92;
    }
  }

  private fireSkill(
    id: string,
    level: number,
    evo: EvolutionConfig | null,
    stats: DerivedStats,
    hero: { x: number; z: number; facing: number },
    host: SkillsHostCallbacks
  ): void {
    const cfg = ACTIVE_MAP.get(id)!;
    const dmg = cfg.baseDamage * (1 + (level - 1) * 0.24) * stats.damageMult * (evo ? evo.damageMult : 1);
    const range = cfg.baseRange * stats.rangeMult * (evo ? evo.rangeMult : 1);
    const dur = cfg.baseDuration * stats.durationMult;
    const label = evo ? evo.name : cfg.name;
    const colorHex = new THREE.Color(evo ? evo.color : cfg.color).getHex();
    const count = 1 + Math.floor((level - 1) / 2) + stats.extraCount;
    const nearest = host.getNearestEnemy(hero.x, hero.z, range + 8);
    const baseAngle = nearest ? Math.atan2(nearest.x - hero.x, nearest.z - hero.z) : hero.facing;

    if (id === 'boomerang') {
      for (let i = 0; i < count; i++) {
        const p = this.acquireProj('boomerang', colorHex);
        if (!p) break;
        const ang = baseAngle + (i - (count - 1) * 0.5) * 0.48;
        p.sourceId = id;
        p.sourceLabel = label;
        p.evolved = Boolean(evo);
        p.x = hero.x;
        p.z = hero.z;
        p.speed = 18 * stats.forceMult;
        p.vx = Math.sin(ang) * p.speed;
        p.vz = Math.cos(ang) * p.speed;
        p.radius = (evo ? 2.15 : 1.35) * stats.rangeMult;
        p.damage = dmg;
        p.knockback = 5.5 * stats.forceMult;
        p.life = dur * (evo ? 1.35 : 1.0);
        p.mesh.scale.setScalar(evo ? 1.75 : 1.05);
      }
      return;
    }

    if (id === 'icicle') {
      const shards = count + (evo ? 2 : 0);
      for (let i = 0; i < shards; i++) {
        const p = this.acquireProj('icicle', colorHex);
        if (!p) break;
        const ang = baseAngle + (i - (shards - 1) * 0.5) * 0.22;
        p.sourceId = id;
        p.sourceLabel = label;
        p.evolved = Boolean(evo);
        p.x = hero.x;
        p.z = hero.z;
        p.speed = 23 * stats.forceMult;
        p.vx = Math.sin(ang) * p.speed;
        p.vz = Math.cos(ang) * p.speed;
        p.radius = 0.95 * stats.rangeMult;
        p.damage = dmg;
        p.knockback = 3.2 * stats.forceMult;
        p.pierceLeft = evo ? 4 : 2;
        p.life = 1.15;
        p.status = 'chill';
        p.mesh.lookAt(hero.x + p.vx, 1.15, hero.z + p.vz);
        p.mesh.scale.setScalar(evo ? 1.45 : 1.0);
      }
      return;
    }

    if (id === 'tornado') {
      const n = Math.min(3, 1 + Math.floor(stats.extraCount / 2) + (evo ? 1 : 0));
      for (let i = 0; i < n; i++) {
        const p = this.acquireProj('tornado', colorHex);
        if (!p) break;
        const ang = baseAngle + (i - (n - 1) * 0.5) * 0.9;
        p.sourceId = id;
        p.sourceLabel = label;
        p.evolved = Boolean(evo);
        p.x = hero.x + Math.sin(ang) * 2.2;
        p.z = hero.z + Math.cos(ang) * 2.2;
        p.speed = 5.4;
        p.vx = Math.sin(ang) * p.speed;
        p.vz = Math.cos(ang) * p.speed;
        p.radius = (evo ? 3.8 : 2.5) * stats.rangeMult;
        p.damage = dmg;
        p.life = dur;
        p.mesh.scale.setScalar(evo ? 1.45 : 1.0);
      }
      return;
    }

    if (id === 'st_domain') {
      host.spawnShockwave(hero.x, hero.z, range, colorHex, 0.42);
      const n = host.queryEnemies(hero.x, hero.z, range, this.scratchEnemies);
      for (let j = 0; j < n; j++) {
        const e = this.scratchEnemies[j];
        if (!e.alive) continue;
        host.applyDamage(e, dmg, {
          sourceId: id,
          sourceLabel: label,
          critChance: stats.critBonus + 0.1,
          knockback: 2.5 * stats.forceMult,
          dirX: e.x - hero.x,
          dirZ: e.z - hero.z,
        });
      }
      if (evo) {
        host.healHero(4);
      }
      return;
    }

    if (id === 'ball_lightning') {
      const orbs = Math.min(5, count + (evo ? 1 : 0));
      for (let i = 0; i < orbs; i++) {
        const p = this.acquireProj('ball_lightning', colorHex);
        if (!p) break;
        p.sourceId = id;
        p.sourceLabel = label;
        p.evolved = Boolean(evo);
        p.angle = (i / orbs) * Math.PI * 2;
        p.orbitRadius = range * 0.9;
        p.speed = evo ? 3.6 : 2.8;
        p.x = hero.x + Math.cos(p.angle) * p.orbitRadius;
        p.z = hero.z + Math.sin(p.angle) * p.orbitRadius;
        p.radius = (evo ? 2.0 : 1.45) * stats.rangeMult;
        p.damage = dmg;
        p.knockback = 2.8 * stats.forceMult;
        p.status = 'shock';
        p.life = dur;
        p.mesh.scale.setScalar(evo ? 1.4 : 1.0);
      }
      return;
    }

    if (id === 'meteorite') {
      const drops = Math.min(4, count + (evo ? 2 : 0));
      for (let i = 0; i < drops; i++) {
        const p = this.acquireProj('meteorite', colorHex);
        if (!p) break;
        const target = i === 0 && nearest ? nearest : null;
        const tx = target ? target.x + (Math.random() - 0.5) * 2.5 : hero.x + (Math.random() - 0.5) * range * 1.1;
        const tz = target ? target.z + (Math.random() - 0.5) * 2.5 : hero.z + (Math.random() - 0.5) * range * 1.1;
        p.sourceId = id;
        p.sourceLabel = label;
        p.evolved = Boolean(evo);
        p.x = tx;
        p.z = tz;
        p.y = 22;
        p.radius = (evo ? 5.2 : 3.8) * stats.rangeMult;
        p.damage = dmg;
        p.knockback = 7.5 * stats.forceMult;
        p.status = 'burn';
        p.life = 0.58 + i * 0.08;
        p.mesh.scale.setScalar(evo ? 1.45 : 1.0);
      }
      return;
    }

    if (id === 'laser_cannon') {
      const ang = baseAngle;
      const endX = hero.x + Math.sin(ang) * range;
      const endZ = hero.z + Math.cos(ang) * range;
      const hy = groundHeightAt(hero.x, hero.z) + 1.3;
      this.spawnBeam(hero.x, hy, hero.z, endX, hy, endZ, colorHex, evo ? 1.65 : 0.95, 0.28);
      host.addTrauma(evo ? 0.2 : 0.1);
      // Sample capsule line along beam
      const steps = 8;
      const hitSet = new Set<number>();
      for (let s = 1; s <= steps; s++) {
        const t = s / steps;
        const sx = hero.x + Math.sin(ang) * range * t;
        const sz = hero.z + Math.cos(ang) * range * t;
        const n = host.queryEnemies(sx, sz, evo ? 1.9 : 1.3, this.scratchEnemies);
        for (let j = 0; j < n; j++) {
          const e = this.scratchEnemies[j];
          if (!e.alive || hitSet.has(e.id)) continue;
          hitSet.add(e.id);
          host.applyDamage(e, dmg, {
            sourceId: id,
            sourceLabel: label,
            critChance: stats.critBonus + 0.18,
            status: 'burn',
            knockback: 4.0 * stats.forceMult,
            dirX: Math.sin(ang),
            dirZ: Math.cos(ang),
          });
          host.spawnBurst(e.x, 1.2, e.z, 5, colorHex, 6, 2.5, 0.5, 0.25);
        }
      }
      return;
    }

    if (id === 'toxic_swamp') {
      const p = this.acquireProj('toxic_swamp', colorHex);
      if (!p) return;
      const tx = nearest ? nearest.x : hero.x + Math.sin(baseAngle) * 6;
      const tz = nearest ? nearest.z : hero.z + Math.cos(baseAngle) * 6;
      p.sourceId = id;
      p.sourceLabel = label;
      p.evolved = Boolean(evo);
      p.x = tx;
      p.z = tz;
      p.radius = (evo ? 4.8 : 3.2) * stats.rangeMult;
      p.damage = dmg;
      p.status = 'poison';
      p.life = dur;
      p.mesh.scale.setScalar(p.radius / 2.6);
      host.spawnDecal('toxic', tx, tz, p.radius * 2.1, dur);
      return;
    }

    if (id === 'lightning_chain') {
      let curX = hero.x;
      let curZ = hero.z;
      const jumps = Math.min(7, 3 + level + stats.extraCount + (evo ? 2 : 0));
      const used = new Set<number>();
      for (let j = 0; j < jumps; j++) {
        const n = host.queryEnemies(curX, curZ, 12 * stats.rangeMult, this.scratchEnemies);
        let best: EnemyEntity | null = null;
        let bestDist = Infinity;
        for (let k = 0; k < n; k++) {
          const e = this.scratchEnemies[k];
          if (!e.alive || used.has(e.id)) continue;
          const d = Math.hypot(e.x - curX, e.z - curZ);
          if (d < bestDist) {
            bestDist = d;
            best = e;
          }
        }
        if (!best) break;
        used.add(best.id);
        this.spawnBeam(curX, 1.5, curZ, best.x, 1.4, best.z, colorHex, evo ? 1.15 : 0.65, 0.22);
        host.applyDamage(best, dmg * Math.pow(0.92, j), {
          sourceId: id,
          sourceLabel: label,
          critChance: stats.critBonus + 0.14,
          status: 'shock',
          knockback: evo ? 6.5 * stats.forceMult : 2.2,
          dirX: best.x - curX,
          dirZ: best.z - curZ,
        });
        host.spawnBurst(best.x, 1.4, best.z, 4, colorHex, 5.5, 2.2, 0.5, 0.24);
        curX = best.x;
        curZ = best.z;
      }
      return;
    }

    if (id === 'whistling_arrow') {
      const arrows = Math.min(5, count + (evo ? 2 : 0));
      for (let i = 0; i < arrows; i++) {
        const p = this.acquireProj('whistling_arrow', colorHex);
        if (!p) break;
        const ang = baseAngle + (i - (arrows - 1) * 0.5) * 0.26;
        p.sourceId = id;
        p.sourceLabel = label;
        p.evolved = Boolean(evo);
        p.x = hero.x;
        p.z = hero.z;
        p.speed = 24 * stats.forceMult;
        p.vx = Math.sin(ang) * p.speed;
        p.vz = Math.cos(ang) * p.speed;
        p.radius = 0.95;
        p.damage = dmg;
        p.pierceLeft = evo ? 4 : 2;
        p.life = dur;
        p.mesh.scale.setScalar(evo ? 1.4 : 1.0);
      }
      return;
    }

    if (id === 'flame_bird' || id === 'frost_bird') {
      const isFire = id === 'flame_bird';
      const p = this.acquireProj(isFire ? 'flame_bird' : 'frost_bird', colorHex);
      if (!p) return;
      p.sourceId = id;
      p.sourceLabel = label;
      p.evolved = Boolean(evo);
      p.x = hero.x + Math.cos(baseAngle) * 1.4;
      p.z = hero.z + Math.sin(baseAngle) * 1.4;
      p.angle = Math.random() * Math.PI * 2;
      p.speed = evo ? 18 : 14;
      p.vx = Math.sin(baseAngle) * p.speed;
      p.vz = Math.cos(baseAngle) * p.speed;
      p.radius = (evo ? 2.4 : 1.65) * stats.rangeMult;
      p.damage = dmg;
      p.knockback = 4.2 * stats.forceMult;
      p.status = isFire ? 'burn' : 'chill';
      p.pierceLeft = evo ? 6 : 3;
      p.life = dur;
      p.mesh.scale.setScalar(evo ? 1.85 : 1.15);
    }
  }

  private detonateMeteor(p: SkillProjectile, host: SkillsHostCallbacks, stats: DerivedStats): void {
    host.spawnShockwave(p.x, p.z, p.radius, p.evolved ? 0xff7a45 : 0xe06738, 0.45);
    host.spawnDecal('scorch', p.x, p.z, p.radius * 1.5, 7.0);
    host.spawnBurst(p.x, groundHeightAt(p.x, p.z) + 0.5, p.z, 14, 0xff7a45, 9.5, 5.5, 0.9, 0.55);
    host.addTrauma(0.24);
    this.splashArea(p.x, p.z, p.radius, p.damage, p.sourceId, p.sourceLabel, 'burn', host, stats);
  }

  private splashArea(
    x: number,
    z: number,
    radius: number,
    damage: number,
    sourceId: string,
    sourceLabel: string,
    status: 'burn' | 'chill' | 'poison' | 'shock' | undefined,
    host: SkillsHostCallbacks,
    stats: DerivedStats
  ): void {
    const n = host.queryEnemies(x, z, radius, this.scratchEnemies);
    for (let j = 0; j < n; j++) {
      const e = this.scratchEnemies[j];
      if (!e.alive) continue;
      host.applyDamage(e, damage, {
        sourceId,
        sourceLabel,
        critChance: stats.critBonus + 0.12,
        status,
        knockback: 5.5 * stats.forceMult,
        dirX: e.x - x,
        dirZ: e.z - z,
      });
    }
  }

  private hitRadiusOnce(
    p: SkillProjectile,
    host: SkillsHostCallbacks,
    stats: DerivedStats,
    consumePierce: boolean
  ): number {
    const n = host.queryEnemies(p.x, p.z, p.radius, this.scratchEnemies);
    let hitCount = 0;
    for (let j = 0; j < n; j++) {
      const e = this.scratchEnemies[j];
      if (!e.alive || p.hitIds.has(e.id)) continue;
      p.hitIds.add(e.id);
      hitCount++;
      host.applyDamage(e, p.damage, {
        sourceId: p.sourceId,
        sourceLabel: p.sourceLabel,
        critChance: stats.critBonus + 0.1,
        status: p.status,
        knockback: p.knockback,
        dirX: p.vx,
        dirZ: p.vz,
      });
      host.spawnBurst(e.x, 1.15, e.z, 4, p.mat.color.getHex(), 5.0, 2.2, 0.5, 0.25);
      if (consumePierce) {
        p.pierceLeft--;
        if (p.pierceLeft <= 0) break;
      }
    }
    return hitCount;
  }

  public dispose(): void {
    Object.values(this.sharedGeos).forEach((g) => g.dispose());
    this.beamGeo.dispose();
    this.projPool.items.forEach((p) => p.mat.dispose());
    this.beams.forEach((b) => b.mat.dispose());
  }
}
