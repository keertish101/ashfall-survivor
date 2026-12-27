/**
 * Central game configuration: state machine types, characters, 12 active skills,
 * 10 passives, 11 evolutions, 5+ enemy archetypes, elite affixes, boss & wave schedules.
 */

export type CharacterId = 'keero' | 'annu';
export type WeatherMode = 'rain' | 'ash' | 'fog';
export type QualityPreset = 'auto' | 'low' | 'medium' | 'high';
export type GamePhase =
  | 'BOOT'
  | 'CHAR_SELECT'
  | 'STARTING_POWER_SELECT'
  | 'PLAYING'
  | 'LEVEL_UP_PICK'
  | 'PAUSED'
  | 'GAME_OVER';

export type EnemyArchetypeId = 'shambler' | 'sprinter' | 'brute' | 'spitter' | 'stalker' | 'boss';
export type EliteAffix = 'armored' | 'volatile' | 'swift' | 'regenerating' | 'vampiric';
export type SupplyKind = 'medkit' | 'magnet' | 'emp' | 'gold';
export type StatusEffectId = 'burn' | 'chill' | 'poison' | 'shock' | 'charmed';

export interface CharacterConfig {
  id: CharacterId;
  name: string;
  role: string;
  portraitUrl: string;
  superName: string;
  superDuration: number;
  superCooldown: number;
  superColor: string;
  accentHex: number;
  maxHp: number;
  moveSpeed: number;
  armor: number;
  critChance: number;
  superSummary: string;
  signatureActiveId: string;
}

export interface ActiveSkillConfig {
  id: string;
  name: string;
  element: 'kinetic' | 'frost' | 'wind' | 'arcane' | 'storm' | 'fire' | 'venom' | 'shadow';
  color: string;
  role: string;
  baseDamage: number;
  cooldown: number;
  baseRange: number;
  baseDuration: number;
  maxLevel: number;
}

export interface PassiveSkillConfig {
  id: string;
  name: string;
  color: string;
  role: string;
  statKey: 'range' | 'maxHp' | 'damage' | 'regen' | 'duration' | 'count' | 'cooldown' | 'magnet' | 'force' | 'crit';
  perLevel: number;
  maxLevel: number;
}

export interface EvolutionConfig {
  id: string;
  name: string;
  activeId: string;
  partnerId: string;
  partnerType: 'passive' | 'active';
  color: string;
  summary: string;
  damageMult: number;
  cooldownMult: number;
  rangeMult: number;
}

export interface EnemyArchetypeConfig {
  id: EnemyArchetypeId;
  name: string;
  baseHp: number;
  speed: number;
  damage: number;
  radius: number;
  xpValue: number;
  scale: number;
  colorHex: number;
}

export interface QualityProfile {
  pixelRatioCap: number;
  shadowMapSize: number;
  shadowsEnabled: boolean;
  bloomEnabled: boolean;
  particleCap: number;
  rainCount: number;
  lodNearDist: number;
  lodMidDist: number;
  farChunkRadius: number;
}

export const WORLD_CONFIG = {
  arenaRadius: 96,
  playableRadius: 82,
  chunkSize: 32,
  maxDt: 0.05,
  spatialCellSize: 4.5,
  bloodMoonIntervalSec: 180, // 03:00, 06:00, 09:00...
  bossIntervalSec: 600, // 10:00, 20:00...
  highwayWidth: 11.5,
  superDurationSec: 10.0,
  hitstopCooldownSec: 0.35,
  baseMagnetRadius: 5.8,
} as const;

export const CAMERA_CONFIG = {
  fov: 38,
  defaultDistance: 40,
  minDistance: 20,
  maxDistance: 64,
  elevationDeg: 49,
  azimuthDeg: 28,
  maxPanOffset: 16,
  followDamping: 6.5,
  zoomDamping: 9.0,
  panDamping: 10.0,
  shakeMaxOffset: 1.15,
  shakeMaxRoll: 0.022,
} as const;

export const LOD_THRESHOLDS = {
  autoDropFps: 42,
  autoRecoverFps: 56,
  sampleWindowFrames: 36,
  nearDist: 28,
  midDist: 56,
} as const;

export const QUALITY_PROFILES: Record<Exclude<QualityPreset, 'auto'>, QualityProfile> = {
  low: {
    pixelRatioCap: 1.0,
    shadowMapSize: 512,
    shadowsEnabled: false,
    bloomEnabled: false,
    particleCap: 120,
    rainCount: 220,
    lodNearDist: 22,
    lodMidDist: 42,
    farChunkRadius: 2,
  },
  medium: {
    pixelRatioCap: 1.5,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    bloomEnabled: false,
    particleCap: 200,
    rainCount: 420,
    lodNearDist: 28,
    lodMidDist: 54,
    farChunkRadius: 2,
  },
  high: {
    pixelRatioCap: 2.0,
    shadowMapSize: 1024,
    shadowsEnabled: true,
    bloomEnabled: true,
    particleCap: 260,
    rainCount: 680,
    lodNearDist: 34,
    lodMidDist: 64,
    farChunkRadius: 3,
  },
};

export const CHARACTERS: Record<CharacterId, CharacterConfig> = {
  keero: {
    id: 'keero',
    name: 'Keero',
    role: 'Heavy Brawler',
    portraitUrl: '/assets/aistudio/image_e98460e8.png',
    superName: 'Seismic Chest Slam',
    superDuration: 10,
    superCooldown: 28,
    superColor: '#d96b38',
    accentHex: 0xd96b38,
    maxHp: 165,
    moveSpeed: 9.4,
    armor: 14,
    critChance: 0.16,
    superSummary: 'Repeated chest slams unleash ground-cracking shockwaves, heavy knockback, and debris launches for 10s.',
    signatureActiveId: 'boomerang',
  },
  annu: {
    id: 'annu',
    name: 'Annu',
    role: 'Gothic Arcanist',
    portraitUrl: '/assets/aistudio/image_b0fa20a9.png',
    superName: 'Heartbreaker Charm',
    superDuration: 10,
    superCooldown: 28,
    superColor: '#e86ca8',
    accentHex: 0xe86ca8,
    maxHp: 128,
    moveSpeed: 10.1,
    armor: 6,
    critChance: 0.24,
    superSummary: 'Radiates an enchanting aura giving enemies glowing pink heart eyes, halting attacks, and amplifying crit damage for 10s.',
    signatureActiveId: 'st_domain',
  },
};

export const ZOMBIE_REFERENCE_URL = '/assets/aistudio/image_d0286b3c.png';

export const ACTIVE_SKILLS: readonly ActiveSkillConfig[] = [
  { id: 'boomerang', name: 'Boomerang', element: 'kinetic', color: '#d4a359', role: 'Returning Arc Blade', baseDamage: 32, cooldown: 1.45, baseRange: 14.0, baseDuration: 1.15, maxLevel: 5 },
  { id: 'icicle', name: 'Icicle', element: 'frost', color: '#6ec4e8', role: 'Piercing Frost Lance', baseDamage: 28, cooldown: 1.15, baseRange: 18.0, baseDuration: 1.0, maxLevel: 5 },
  { id: 'tornado', name: 'Tornado', element: 'wind', color: '#9bb5c7', role: 'Drifting Vortex', baseDamage: 18, cooldown: 2.8, baseRange: 13.0, baseDuration: 3.4, maxLevel: 5 },
  { id: 'st_domain', name: 'ST Domain', element: 'arcane', color: '#c484e8', role: 'Pulse Field Ward', baseDamage: 20, cooldown: 0.95, baseRange: 6.2, baseDuration: 0.95, maxLevel: 5 },
  { id: 'ball_lightning', name: 'Ball Lightning', element: 'storm', color: '#64a2ff', role: 'Orbiting Plasma Orb', baseDamage: 26, cooldown: 3.1, baseRange: 6.8, baseDuration: 3.2, maxLevel: 5 },
  { id: 'meteorite', name: 'Meteorite Technique', element: 'fire', color: '#e06738', role: 'Impact Barrage', baseDamage: 62, cooldown: 3.2, baseRange: 18.0, baseDuration: 0.85, maxLevel: 5 },
  { id: 'laser_cannon', name: 'Laser Cannon', element: 'storm', color: '#ff7d6b', role: 'Focused Thermal Beam', baseDamage: 48, cooldown: 2.6, baseRange: 19.0, baseDuration: 0.35, maxLevel: 5 },
  { id: 'toxic_swamp', name: 'Toxic Swamp', element: 'venom', color: '#7cc957', role: 'Corrosive Hazard Pool', baseDamage: 16, cooldown: 3.1, baseRange: 12.0, baseDuration: 4.5, maxLevel: 5 },
  { id: 'lightning_chain', name: 'Lightning Chain', element: 'storm', color: '#8cc5ff', role: 'Arcing Jump Bolt', baseDamage: 36, cooldown: 1.9, baseRange: 15.0, baseDuration: 0.25, maxLevel: 5 },
  { id: 'whistling_arrow', name: 'Whistling Arrow', element: 'shadow', color: '#c4cad4', role: 'Homing Ricochet Shaft', baseDamage: 30, cooldown: 1.2, baseRange: 20.0, baseDuration: 1.5, maxLevel: 5 },
  { id: 'flame_bird', name: 'Flame Bird', element: 'fire', color: '#f0823c', role: 'Scorching Familiar', baseDamage: 34, cooldown: 2.2, baseRange: 16.0, baseDuration: 2.4, maxLevel: 5 },
  { id: 'frost_bird', name: 'Frost Bird', element: 'frost', color: '#79d1e0', role: 'Chilling Familiar', baseDamage: 30, cooldown: 2.2, baseRange: 16.0, baseDuration: 2.4, maxLevel: 5 },
] as const;

export const PASSIVE_SKILLS: readonly PassiveSkillConfig[] = [
  { id: 'range_ext', name: 'Range Extension', color: '#d4a359', role: '+Area & Reach', statKey: 'range', perLevel: 0.14, maxLevel: 5 },
  { id: 'robust_health', name: 'Robust Health', color: '#d45d63', role: '+Max Vitality', statKey: 'maxHp', perLevel: 0.2, maxLevel: 5 },
  { id: 'attack_inc', name: 'Attack Increase', color: '#e07a3d', role: '+Raw Damage', statKey: 'damage', perLevel: 0.14, maxLevel: 5 },
  { id: 'heal_magic', name: 'Heal Magic', color: '#78c982', role: '+HP Regeneration', statKey: 'regen', perLevel: 1.2, maxLevel: 5 },
  { id: 'lasting_mana', name: 'Lasting Mana', color: '#6ba8e5', role: '+Skill Duration', statKey: 'duration', perLevel: 0.16, maxLevel: 5 },
  { id: 'multi_cast', name: 'Multiple Casting', color: '#c98be8', role: '+Projectile Count', statKey: 'count', perLevel: 1, maxLevel: 3 },
  { id: 'smart_mind', name: 'Smart Mind', color: '#8ecae6', role: '-Cooldown Time', statKey: 'cooldown', perLevel: -0.09, maxLevel: 5 },
  { id: 'magnetic_force', name: 'Magnetic Force', color: '#7fc8a9', role: '+Pickup Pull Radius', statKey: 'magnet', perLevel: 0.3, maxLevel: 5 },
  { id: 'powerful_launch', name: 'Powerful Launch', color: '#e6b85c', role: '+Speed & Knockback', statKey: 'force', perLevel: 0.16, maxLevel: 5 },
  { id: 'weakness_strike', name: 'Weakness Strike', color: '#e85d75', role: '+Crit Rate & Damage', statKey: 'crit', perLevel: 0.08, maxLevel: 5 },
] as const;

export const EVOLUTIONS: readonly EvolutionConfig[] = [
  { id: 'super_boomerang', name: 'Super Boomerang', activeId: 'boomerang', partnerId: 'range_ext', partnerType: 'passive', color: '#f0b85b', summary: 'Oversized twin-ring glaives cleave wide arcs.', damageMult: 2.0, cooldownMult: 0.78, rangeMult: 1.45 },
  { id: 'ice_blast', name: 'Ice Blast', activeId: 'icicle', partnerId: 'robust_health', partnerType: 'passive', color: '#8ce0ff', summary: 'Impacts detonate in shattering cryo bursts.', damageMult: 1.9, cooldownMult: 0.8, rangeMult: 1.4 },
  { id: 'hurricane', name: 'Hurricane', activeId: 'tornado', partnerId: 'attack_inc', partnerType: 'passive', color: '#b8d4e8', summary: 'Relentless gale draws and tears hordes inward.', damageMult: 2.1, cooldownMult: 0.74, rangeMult: 1.55 },
  { id: 'absolute_domain', name: 'Absolute Domain', activeId: 'st_domain', partnerId: 'heal_magic', partnerType: 'passive', color: '#e396ff', summary: 'Sanctified ring burns foes while mending vitality.', damageMult: 1.85, cooldownMult: 0.72, rangeMult: 1.55 },
  { id: 'lightning_field', name: 'Lightning Field', activeId: 'ball_lightning', partnerId: 'lasting_mana', partnerType: 'passive', color: '#7dbaff', summary: 'Persistent storm grid links orbiting plasma.', damageMult: 1.95, cooldownMult: 0.75, rangeMult: 1.38 },
  { id: 'meteor_shower', name: 'Meteor Shower', activeId: 'meteorite', partnerId: 'multi_cast', partnerType: 'passive', color: '#ff7a45', summary: 'Continuous rain of molten sky-stones.', damageMult: 2.05, cooldownMult: 0.62, rangeMult: 1.4 },
  { id: 'electric_laser_gun', name: 'Electric Laser Gun', activeId: 'laser_cannon', partnerId: 'smart_mind', partnerType: 'passive', color: '#ff9070', summary: 'Rapid high-voltage beam with piercing arc.', damageMult: 2.1, cooldownMult: 0.64, rangeMult: 1.4 },
  { id: 'poison_nova', name: 'Poison Nova', activeId: 'toxic_swamp', partnerId: 'magnetic_force', partnerType: 'passive', color: '#97e36b', summary: 'Imploding miasma pulls and melts clusters.', damageMult: 1.95, cooldownMult: 0.74, rangeMult: 1.55 },
  { id: 'charge_lightning', name: 'Charge Lightning', activeId: 'lightning_chain', partnerId: 'powerful_launch', partnerType: 'passive', color: '#a8d8ff', summary: 'Overcharged arcs blast enemies backward.', damageMult: 2.0, cooldownMult: 0.72, rangeMult: 1.4 },
  { id: 'shadowless_arrow', name: 'Shadowless Arrow', activeId: 'whistling_arrow', partnerId: 'weakness_strike', partnerType: 'passive', color: '#e6ecf5', summary: 'Phantom volley hunts weak points automatically.', damageMult: 2.1, cooldownMult: 0.68, rangeMult: 1.35 },
  { id: 'fire_ice_phoenix', name: 'Fire and Ice Phoenix', activeId: 'flame_bird', partnerId: 'frost_bird', partnerType: 'active', color: '#ff99c8', summary: 'Twin elemental sovereign sweeps molten frost.', damageMult: 2.35, cooldownMult: 0.68, rangeMult: 1.6 },
] as const;

export const ENEMY_ARCHETYPES: Record<EnemyArchetypeId, EnemyArchetypeConfig> = {
  shambler: { id: 'shambler', name: 'Shambler', baseHp: 56, speed: 3.1, damage: 11, radius: 0.72, xpValue: 10, scale: 1.0, colorHex: 0xb6c656 },
  sprinter: { id: 'sprinter', name: 'Sprinter', baseHp: 38, speed: 6.1, damage: 10, radius: 0.62, xpValue: 14, scale: 0.92, colorHex: 0xc97b52 },
  brute: { id: 'brute', name: 'Brute', baseHp: 175, speed: 2.25, damage: 22, radius: 1.18, xpValue: 28, scale: 1.45, colorHex: 0x6b7078 },
  spitter: { id: 'spitter', name: 'Spitter', baseHp: 64, speed: 3.2, damage: 14, radius: 0.76, xpValue: 18, scale: 1.05, colorHex: 0x76c957 },
  stalker: { id: 'stalker', name: 'Stalker', baseHp: 72, speed: 5.2, damage: 15, radius: 0.7, xpValue: 20, scale: 0.88, colorHex: 0x8e5ea2 },
  boss: { id: 'boss', name: 'Ash Colossus', baseHp: 2400, speed: 2.85, damage: 30, radius: 2.25, xpValue: 260, scale: 2.75, colorHex: 0xc22e3d },
};

export const ELITE_AFFIXES: readonly { id: EliteAffix; label: string; colorHex: number; hpMult: number; spdMult: number }[] = [
  { id: 'armored', label: 'Armored', colorHex: 0x9aa6b8, hpMult: 2.2, spdMult: 0.95 },
  { id: 'volatile', label: 'Volatile', colorHex: 0xf07838, hpMult: 1.5, spdMult: 1.05 },
  { id: 'swift', label: 'Swift', colorHex: 0x5cc8ff, hpMult: 1.45, spdMult: 1.38 },
  { id: 'regenerating', label: 'Regenerating', colorHex: 0x74d16f, hpMult: 1.7, spdMult: 1.0 },
  { id: 'vampiric', label: 'Vampiric', colorHex: 0xc93b5a, hpMult: 1.8, spdMult: 1.08 },
] as const;

export const SUPER_OVERCLOCK_TIERS = [
  { tier: 1, label: 'Base', dmgMult: 1.0, radiusMult: 1.0, pulseRateMult: 1.0, costKills: 0 },
  { tier: 2, label: 'Overclock I', dmgMult: 1.38, radiusMult: 1.18, pulseRateMult: 1.18, costKills: 25 },
  { tier: 3, label: 'Overclock II', dmgMult: 1.85, radiusMult: 1.35, pulseRateMult: 1.35, costKills: 70 },
] as const;

export const WEATHER_MODES: readonly WeatherMode[] = ['rain', 'ash', 'fog'] as const;

export const POOL_CAPS = {
  particles: 260,
  decals: 72,
  enemies: 120,
  projectiles: 96,
  gems: 140,
  hazards: 28,
  supplyPods: 8,
  floatingTexts: 32,
} as const;
