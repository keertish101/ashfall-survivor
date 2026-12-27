import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ACTIVE_SKILLS,
  CAMERA_CONFIG,
  EVOLUTIONS,
  PASSIVE_SKILLS,
  WORLD_CONFIG,
} from './config';
import { createSeededRng, ObjectPool, SpatialHashGrid } from './pool';
import {
  addXpWithOverflow,
  applyDeadzone,
  canTransitionPhase,
  clampCameraDistance,
  clampDt,
  clampPanOffset,
  clampWorldPosition,
  computeTraumaShake,
  evaluateAutoQuality,
  formatTimerMMSS,
  getEligibleEvolutions,
  groundHeightAt,
  parseSeedToUint32,
  resolveDamage,
  rollLevelUpCards,
} from './rules';

test('config defines exact roster of 12 actives, 10 passives, and 11 evolutions', () => {
  assert.equal(ACTIVE_SKILLS.length, 12);
  assert.equal(PASSIVE_SKILLS.length, 10);
  assert.equal(EVOLUTIONS.length, 11);

  const activeIds = new Set(ACTIVE_SKILLS.map((s) => s.id));
  const passiveIds = new Set(PASSIVE_SKILLS.map((s) => s.id));
  for (const evo of EVOLUTIONS) {
    assert.equal(activeIds.has(evo.activeId), true, `Missing active ${evo.activeId} for ${evo.name}`);
    if (evo.partnerType === 'passive') {
      assert.equal(passiveIds.has(evo.partnerId), true, `Missing passive ${evo.partnerId} for ${evo.name}`);
    } else {
      assert.equal(activeIds.has(evo.partnerId), true, `Missing active partner ${evo.partnerId} for ${evo.name}`);
    }
  }
});

test('unified resolveDamage handles base, armor, armored elite, crit, charmed bonus, and kill clamping', () => {
  const target = { hp: 100, maxHp: 100, alive: true, armor: 0, charmedTimer: 0, eliteAffix: null };
  const hit1 = resolveDamage(target, 30, { sourceId: 'boomerang', sourceLabel: 'Boomerang', isCrit: false });
  assert.equal(hit1.applied, 30);
  assert.equal(target.hp, 70);
  assert.equal(hit1.killed, false);

  // Charmed crit bonus amplifies damage strongly
  target.charmedTimer = 5;
  const hit2 = resolveDamage(target, 40, { sourceId: 'super_annu', sourceLabel: 'Charm', isCrit: true, critMult: 2.0, charmedCritBonus: 1.5 });
  assert.equal(hit2.applied, 120);
  assert.equal(target.hp, 0);
  assert.equal(target.alive, false);
  assert.equal(hit2.killed, true);

  // Dead target takes zero damage
  const deadHit = resolveDamage(target, 50, { sourceId: 'icicle', sourceLabel: 'Icicle' });
  assert.equal(deadHit.applied, 0);

  // Elite Armored mitigation unless ignored
  const elite = { hp: 200, maxHp: 200, alive: true, eliteAffix: 'armored' };
  const mitigated = resolveDamage(elite, 100, { sourceId: 'icicle', sourceLabel: 'Icicle', isCrit: false });
  assert.equal(mitigated.applied, 65);
  const pierced = resolveDamage(elite, 100, { sourceId: 'barrel', sourceLabel: 'Barrel', isCrit: false, ignoreArmor: true });
  assert.equal(pierced.applied, 100);
});

test('addXpWithOverflow cleanly carries overflow XP across level-up boundary', () => {
  const res = addXpWithOverflow({ level: 1, xp: 20, xpToNext: 32 }, 25);
  assert.equal(res.leveledUp, true);
  assert.equal(res.next.level, 2);
  assert.equal(res.next.xp, 13);
  assert.ok(res.next.xpToNext > 32);
});

test('rollLevelUpCards returns 3 distinct cards and prioritizes eligible evolutions', () => {
  const rng = createSeededRng(42);
  const inv = {
    actives: { boomerang: 1, flame_bird: 1, frost_bird: 1 },
    passives: { range_ext: 1 },
    evolutions: [],
  };
  const eligible = getEligibleEvolutions(inv);
  assert.ok(eligible.some((e) => e.id === 'super_boomerang'));
  assert.ok(eligible.some((e) => e.id === 'fire_ice_phoenix'));

  const cards = rollLevelUpCards(inv, rng);
  assert.equal(cards.length, 3);
  const ids = new Set(cards.map((c) => c.id));
  assert.equal(ids.size, 3);
  assert.ok(cards.some((c) => c.kind === 'evolution'));
});

test('state machine validates explicit BOOT -> CHAR_SELECT -> STARTING_POWER_SELECT -> PLAYING <-> LEVEL_UP_PICK -> PAUSED -> GAME_OVER', () => {
  assert.equal(canTransitionPhase('BOOT', 'CHAR_SELECT'), true);
  assert.equal(canTransitionPhase('CHAR_SELECT', 'STARTING_POWER_SELECT'), true);
  assert.equal(canTransitionPhase('STARTING_POWER_SELECT', 'PLAYING'), true);
  assert.equal(canTransitionPhase('PLAYING', 'LEVEL_UP_PICK'), true);
  assert.equal(canTransitionPhase('LEVEL_UP_PICK', 'PLAYING'), true);
  assert.equal(canTransitionPhase('PLAYING', 'PAUSED'), true);
  assert.equal(canTransitionPhase('PAUSED', 'PLAYING'), true);
  assert.equal(canTransitionPhase('PLAYING', 'GAME_OVER'), true);
  assert.equal(canTransitionPhase('BOOT', 'GAME_OVER'), false);
  assert.equal(canTransitionPhase('CHAR_SELECT', 'LEVEL_UP_PICK'), false);
});

test('clampDt strictly enforces 0.05s cap and rejects invalid values', () => {
  assert.equal(clampDt(0.016), 0.016);
  assert.equal(clampDt(3.2), WORLD_CONFIG.maxDt);
  assert.equal(clampDt(-1), 0);
  assert.equal(clampDt(Number.NaN), 0);
});

test('camera zoom, pan, and world boundary clamping work accurately', () => {
  assert.equal(clampCameraDistance(5), CAMERA_CONFIG.minDistance);
  assert.equal(clampCameraDistance(120), CAMERA_CONFIG.maxDistance);
  assert.equal(clampCameraDistance(36), 36);

  const pan = clampPanOffset(30, 40, 10);
  assert.ok(Math.abs(Math.hypot(pan.x, pan.z) - 10) < 1e-6);

  const inside = clampWorldPosition(12, -8);
  assert.equal(inside.clamped, false);
  const outside = clampWorldPosition(200, 0);
  assert.equal(outside.clamped, true);
  assert.ok(Math.abs(Math.hypot(outside.x, outside.z) - WORLD_CONFIG.playableRadius) < 1e-6);
});

test('deadzone filters tiny jitter and rescales full tilt to 1.0', () => {
  const idle = applyDeadzone(0.05, 0.04, 0.14);
  assert.equal(idle.mag, 0);
  const full = applyDeadzone(1, 0, 0.14);
  assert.ok(Math.abs(full.mag - 1.0) < 1e-6);
  assert.ok(Math.abs(full.x - 1.0) < 1e-6);
});

test('ObjectPool reuses fixed slots without growing capacity', () => {
  const pool = new ObjectPool(4, (i) => ({ id: i, active: false }));
  const a = pool.acquire();
  const b = pool.acquire();
  assert.equal(pool.activeCount, 2);
  assert.equal(pool.utilization, 0.5);
  pool.release(a!);
  assert.equal(pool.activeCount, 1);
  const c = pool.acquire();
  assert.ok(c !== null && b !== null);
  pool.acquire();
  pool.acquire();
  assert.equal(pool.activeCount, 4);
  const overflow = pool.acquire(true);
  assert.ok(overflow !== null);
  assert.equal(pool.activeCount, 4);
});

test('SpatialHashGrid returns exact nearby items in O(n) radius query', () => {
  const grid = new SpatialHashGrid<{ id: number; x: number; z: number; radius: number }>(4.5, 32);
  grid.insert({ id: 1, x: 0, z: 0, radius: 1 });
  grid.insert({ id: 2, x: 2.5, z: 0, radius: 1 });
  grid.insert({ id: 3, x: 40, z: -22, radius: 1 });
  const out: Array<{ id: number; x: number; z: number; radius: number }> = [];
  const count = grid.queryRadius(0, 0, 2.0, out);
  assert.equal(count, 2);
  assert.deepEqual(
    out.map((o) => o.id).sort((a, b) => a - b),
    [1, 2]
  );
  grid.clear();
  assert.equal(grid.itemCount, 0);
  assert.equal(grid.cellCount, 0);
});

test('seeded PRNG and ground heightfield are deterministic and flat on highway', () => {
  const s1 = parseSeedToUint32('KEERO7');
  const rngA = createSeededRng(s1);
  const rngB = createSeededRng(s1);
  assert.equal(rngA(), rngB());
  assert.equal(rngA(), rngB());

  assert.ok(Math.abs(groundHeightAt(0, 0)) < 1e-4);
  assert.equal(formatTimerMMSS(185), '03:05');
  assert.equal(computeTraumaShake(0.5), 0.25);
  assert.equal(evaluateAutoQuality(30, 2), 1);
  assert.equal(evaluateAutoQuality(60, 1), 2);
});
