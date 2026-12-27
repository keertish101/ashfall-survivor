/**
 * Pure decoupled simulation math, unified damage pipeline rules,
 * XP overflow carry, level-up 3-card rolling, and state machine validation.
 */
import {
  ACTIVE_SKILLS,
  CAMERA_CONFIG,
  EVOLUTIONS,
  LOD_THRESHOLDS,
  PASSIVE_SKILLS,
  WORLD_CONFIG,
  type EvolutionConfig,
  type GamePhase,
  type StatusEffectId,
} from './config';

export interface DamageableTarget {
  hp: number;
  maxHp: number;
  alive: boolean;
  armor?: number;
  charmedTimer?: number;
  eliteAffix?: string | null;
}

export interface DamageMeta {
  sourceId: string;
  sourceLabel: string;
  isCrit?: boolean;
  critChance?: number;
  critMult?: number;
  charmedCritBonus?: number;
  ignoreArmor?: boolean;
  status?: StatusEffectId;
  knockback?: number;
  dirX?: number;
  dirZ?: number;
  rng?: () => number;
}

export interface DamageResult {
  applied: number;
  isCrit: boolean;
  killed: boolean;
  remainingHp: number;
}

/**
 * Single verified pure damage calculation used by applyDamage() across ALL sources:
 * starting power, 12 actives, 11 evolutions, Keero Seismic Chest Slam,
 * Annu Heartbreaker Charm bonus crits, barrels/transformers, and status DOTs.
 */
export function resolveDamage(target: DamageableTarget, rawAmount: number, meta: DamageMeta): DamageResult {
  if (!target.alive || !Number.isFinite(rawAmount) || rawAmount <= 0) {
    return { applied: 0, isCrit: false, killed: false, remainingHp: Math.max(0, target.hp) };
  }

  const rng = meta.rng ?? Math.random;
  const charmed = (target.charmedTimer ?? 0) > 0;
  const baseCritChance = meta.critChance ?? 0.1;
  const effectiveCritChance = Math.min(0.95, baseCritChance + (charmed ? 0.35 : 0));
  const isCrit = meta.isCrit ?? rng() < effectiveCritChance;

  let dmg = rawAmount;
  if (isCrit) {
    dmg *= meta.critMult ?? 1.75;
  }
  if (charmed) {
    dmg *= meta.charmedCritBonus ?? 1.45;
  }

  // Elite Armored mitigation unless bypassed
  if (!meta.ignoreArmor && target.eliteAffix === 'armored') {
    dmg *= 0.65;
  }
  if (!meta.ignoreArmor && target.armor && target.armor > 0) {
    dmg = dmg * (100 / (100 + target.armor));
  }

  const applied = Math.max(1, Math.round(dmg));
  target.hp = Math.max(0, target.hp - applied);
  const killed = target.hp <= 0;
  if (killed) {
    target.alive = false;
  }

  return { applied, isCrit, killed, remainingHp: target.hp };
}

export interface XpState {
  level: number;
  xp: number;
  xpToNext: number;
}

export function xpForLevel(level: number): number {
  return Math.round(32 + (level - 1) * 26 + Math.pow(Math.max(0, level - 1), 1.35) * 10);
}

/**
 * Add XP while cleanly preserving overflow across thresholds and signaling level-up pause.
 */
export function addXpWithOverflow(state: XpState, amount: number): { next: XpState; leveledUp: boolean } {
  let xp = state.xp + Math.max(0, amount);
  let level = state.level;
  let xpToNext = state.xpToNext > 0 ? state.xpToNext : xpForLevel(level);
  let leveledUp = false;

  if (xp >= xpToNext) {
    xp -= xpToNext;
    level += 1;
    xpToNext = xpForLevel(level);
    leveledUp = true;
  }
  return { next: { level, xp, xpToNext }, leveledUp };
}

export interface UpgradeCardOption {
  id: string;
  kind: 'active' | 'passive' | 'evolution';
  name: string;
  subtitle: string;
  color: string;
  levelAfter: number;
  isNew: boolean;
  element?: string;
}

export interface SkillInventorySnapshot {
  actives: Record<string, number>;
  passives: Record<string, number>;
  evolutions: string[];
}

export function getEligibleEvolutions(inv: SkillInventorySnapshot): EvolutionConfig[] {
  const evolved = new Set(inv.evolutions);
  return EVOLUTIONS.filter((evo) => {
    if (evolved.has(evo.id)) return false;
    const hasActive = (inv.actives[evo.activeId] ?? 0) >= 1;
    const hasPartner =
      evo.partnerType === 'passive'
        ? (inv.passives[evo.partnerId] ?? 0) >= 1
        : (inv.actives[evo.partnerId] ?? 0) >= 1;
    return hasActive && hasPartner;
  });
}

/**
 * Roll up to 3 completely distinct random upgrade cards (prioritizing eligible evolutions).
 */
export function rollLevelUpCards(inv: SkillInventorySnapshot, rng: () => number = Math.random): UpgradeCardOption[] {
  const candidates: UpgradeCardOption[] = [];

  for (const evo of getEligibleEvolutions(inv)) {
    candidates.push({
      id: evo.id,
      kind: 'evolution',
      name: evo.name,
      subtitle: evo.summary,
      color: evo.color,
      levelAfter: 1,
      isNew: true,
    });
  }

  for (const act of ACTIVE_SKILLS) {
    const cur = inv.actives[act.id] ?? 0;
    if (cur < act.maxLevel) {
      candidates.push({
        id: act.id,
        kind: 'active',
        name: act.name,
        subtitle: cur === 0 ? `New · ${act.role}` : `Lv ${cur + 1} · +Damage & Reach`,
        color: act.color,
        levelAfter: cur + 1,
        isNew: cur === 0,
        element: act.element,
      });
    }
  }

  for (const pas of PASSIVE_SKILLS) {
    const cur = inv.passives[pas.id] ?? 0;
    if (cur < pas.maxLevel) {
      candidates.push({
        id: pas.id,
        kind: 'passive',
        name: pas.name,
        subtitle: cur === 0 ? `New · ${pas.role}` : `Lv ${cur + 1} · ${pas.role}`,
        color: pas.color,
        levelAfter: cur + 1,
        isNew: cur === 0,
      });
    }
  }

  // Shuffle Fisher-Yates (deterministic when seeded rng passed)
  for (let i = candidates.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    const tmp = candidates[i];
    candidates[i] = candidates[j];
    candidates[j] = tmp;
  }

  // Always bubble at least one eligible evolution to the top when available
  const evoIdx = candidates.findIndex((c) => c.kind === 'evolution');
  if (evoIdx > 2) {
    const [evo] = candidates.splice(evoIdx, 1);
    candidates.unshift(evo);
  }

  return candidates.slice(0, 3);
}

const VALID_TRANSITIONS: Record<GamePhase, GamePhase[]> = {
  BOOT: ['CHAR_SELECT', 'PLAYING'],
  CHAR_SELECT: ['STARTING_POWER_SELECT', 'PLAYING'],
  STARTING_POWER_SELECT: ['CHAR_SELECT', 'PLAYING'],
  PLAYING: ['LEVEL_UP_PICK', 'PAUSED', 'GAME_OVER', 'CHAR_SELECT'],
  LEVEL_UP_PICK: ['PLAYING', 'PAUSED', 'GAME_OVER'],
  PAUSED: ['PLAYING', 'CHAR_SELECT', 'STARTING_POWER_SELECT'],
  GAME_OVER: ['CHAR_SELECT', 'STARTING_POWER_SELECT', 'PLAYING'],
};

export function canTransitionPhase(from: GamePhase, to: GamePhase): boolean {
  return VALID_TRANSITIONS[from]?.includes(to) ?? false;
}

export function clampDt(rawDtSeconds: number): number {
  if (!Number.isFinite(rawDtSeconds) || rawDtSeconds < 0) return 0;
  return Math.min(rawDtSeconds, WORLD_CONFIG.maxDt);
}

export function clampCameraDistance(dist: number): number {
  if (!Number.isFinite(dist)) return CAMERA_CONFIG.defaultDistance;
  return Math.max(CAMERA_CONFIG.minDistance, Math.min(CAMERA_CONFIG.maxDistance, dist));
}

export function clampPanOffset(x: number, z: number, limit: number = CAMERA_CONFIG.maxPanOffset): { x: number; z: number } {
  const lenSq = x * x + z * z;
  const maxSq = limit * limit;
  if (lenSq <= maxSq) return { x, z };
  const inv = limit / Math.sqrt(lenSq);
  return { x: x * inv, z: z * inv };
}

export function clampWorldPosition(x: number, z: number, radius: number = WORLD_CONFIG.playableRadius): { x: number; z: number; clamped: boolean } {
  const lenSq = x * x + z * z;
  if (lenSq <= radius * radius) return { x, z, clamped: false };
  const inv = radius / Math.sqrt(lenSq);
  return { x: x * inv, z: z * inv, clamped: true };
}

export function dampFactor(lambda: number, dt: number): number {
  return 1 - Math.exp(-lambda * Math.max(0, dt));
}

export function computeTraumaShake(trauma: number): number {
  const t = Math.max(0, Math.min(1, trauma));
  return t * t;
}

export function applyDeadzone(dx: number, dy: number, deadzone: number): { x: number; y: number; mag: number } {
  const dz = Math.max(0, Math.min(0.45, deadzone));
  const rawMag = Math.hypot(dx, dy);
  if (rawMag <= dz || rawMag === 0) return { x: 0, y: 0, mag: 0 };
  const clamped = Math.min(1, rawMag);
  const rescaled = (clamped - dz) / (1 - dz);
  return {
    x: (dx / rawMag) * rescaled,
    y: (dy / rawMag) * rescaled,
    mag: rescaled,
  };
}

export function formatTimerMMSS(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export function evaluateAutoQuality(currentFps: number, currentTier: 0 | 1 | 2): 0 | 1 | 2 {
  if (currentFps < LOD_THRESHOLDS.autoDropFps && currentTier > 0) {
    return (currentTier - 1) as 0 | 1 | 2;
  }
  if (currentFps > LOD_THRESHOLDS.autoRecoverFps && currentTier < 2) {
    return (currentTier + 1) as 0 | 1 | 2;
  }
  return currentTier;
}

export function parseSeedToUint32(seedInput: string): number {
  const clean = seedInput.trim().toUpperCase();
  if (!clean) return 0x4b454552;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < clean.length; i++) {
    h ^= clean.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h === 0 ? 1 : h;
}

export function generateSeedCode(randomSource: () => number = Math.random): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += alphabet[Math.floor(randomSource() * alphabet.length) % alphabet.length];
  }
  return out;
}

export function groundHeightAt(x: number, z: number): number {
  const highwayCenterX = Math.sin(z * 0.022) * 8.5;
  const distFromRoad = Math.abs(x - highwayCenterX);
  const roadFlat = Math.max(0, Math.min(1, (distFromRoad - WORLD_CONFIG.highwayWidth * 0.55) / 10.0));
  const smoothRoad = roadFlat * roadFlat * (3 - 2 * roadFlat);

  const hills =
    Math.sin(x * 0.055) * Math.cos(z * 0.048) * 0.65 +
    Math.sin((x + z) * 0.028) * 0.55;

  const dist = Math.hypot(x, z);
  const rimT = Math.max(0, (dist - (WORLD_CONFIG.playableRadius - 6)) / 24);
  const rimRise = rimT * rimT * 8.5;

  return hills * smoothRoad + rimRise;
}
