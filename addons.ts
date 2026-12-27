/**
 * Addons & Meta Combat Telemetry Systems:
 * - Combo & kill-streak multiplier
 * - Super Mastery / Overclock tiers (3 run-based levels within 10s cap)
 * - Per-skill DPS breakdown tracker for Run Summary
 * - Floating world-space damage number ring buffer (projected to screen safely)
 */
import { SUPER_OVERCLOCK_TIERS } from './config';

export interface FloatingDamageNumber {
  active: boolean;
  id: number;
  wx: number;
  wy: number;
  wz: number;
  text: string;
  color: string;
  isCrit: boolean;
  age: number;
  life: number;
  sx: number;
  sy: number;
  visible: boolean;
}

export class AddonsTracker {
  public comboCount = 0;
  public maxCombo = 0;
  public comboTimer = 0;
  public kills = 0;
  public eliteKills = 0;
  public goldEarned = 0;
  public damageDealtBySource = new Map<string, { label: string; total: number }>();

  public readonly floatingNumbers: FloatingDamageNumber[];
  private floatCursor = 0;
  private nextFloatId = 1;

  constructor(maxFloating = 28) {
    this.floatingNumbers = new Array<FloatingDamageNumber>(maxFloating);
    for (let i = 0; i < maxFloating; i++) {
      this.floatingNumbers[i] = {
        active: false,
        id: 0,
        wx: 0,
        wy: 0,
        wz: 0,
        text: '',
        color: '#ece9e4',
        isCrit: false,
        age: 0,
        life: 0.72,
        sx: 0,
        sy: 0,
        visible: false,
      };
    }
  }

  public reset(): void {
    this.comboCount = 0;
    this.maxCombo = 0;
    this.comboTimer = 0;
    this.kills = 0;
    this.eliteKills = 0;
    this.goldEarned = 0;
    this.damageDealtBySource.clear();
    for (let i = 0; i < this.floatingNumbers.length; i++) {
      this.floatingNumbers[i].active = false;
      this.floatingNumbers[i].visible = false;
    }
  }

  public recordDamage(sourceId: string, sourceLabel: string, amount: number): void {
    if (amount <= 0) return;
    const entry = this.damageDealtBySource.get(sourceId);
    if (entry) {
      entry.total += amount;
    } else {
      this.damageDealtBySource.set(sourceId, { label: sourceLabel, total: amount });
    }
  }

  public recordKill(isElite: boolean): void {
    this.kills += 1;
    if (isElite) this.eliteKills += 1;
    this.comboCount += 1;
    this.comboTimer = 3.6;
    if (this.comboCount > this.maxCombo) this.maxCombo = this.comboCount;
  }

  public getComboMultiplier(): number {
    return 1 + Math.min(1.5, Math.floor(this.comboCount / 8) * 0.15);
  }

  public getOverclockTier(): (typeof SUPER_OVERCLOCK_TIERS)[number] {
    let best: (typeof SUPER_OVERCLOCK_TIERS)[number] = SUPER_OVERCLOCK_TIERS[0];
    for (const tier of SUPER_OVERCLOCK_TIERS) {
      if (this.kills >= tier.costKills) best = tier;
    }
    return best;
  }

  public spawnFloatingText(wx: number, wy: number, wz: number, text: string, color: string, isCrit = false): void {
    const slot = this.floatingNumbers[this.floatCursor];
    this.floatCursor = (this.floatCursor + 1) % this.floatingNumbers.length;
    slot.active = true;
    slot.id = this.nextFloatId++;
    slot.wx = wx + (Math.random() - 0.5) * 0.65;
    slot.wy = wy;
    slot.wz = wz + (Math.random() - 0.5) * 0.65;
    slot.text = text;
    slot.color = color;
    slot.isCrit = isCrit;
    slot.age = 0;
    slot.life = isCrit ? 0.92 : 0.68;
    slot.visible = true;
  }

  public tick(dt: number): void {
    if (this.comboTimer > 0) {
      this.comboTimer = Math.max(0, this.comboTimer - dt);
      if (this.comboTimer <= 0) this.comboCount = 0;
    }
    for (let i = 0; i < this.floatingNumbers.length; i++) {
      const f = this.floatingNumbers[i];
      if (!f.active) continue;
      f.age += dt;
      f.wy += dt * (f.isCrit ? 2.8 : 1.9);
      if (f.age >= f.life) {
        f.active = false;
        f.visible = false;
      }
    }
  }

  public getDpsBreakdown(elapsedSec: number): Array<{ label: string; total: number; dps: number }> {
    const denom = Math.max(1, elapsedSec);
    return Array.from(this.damageDealtBySource.values())
      .map((e) => ({ label: e.label, total: Math.round(e.total), dps: Math.round(e.total / denom) }))
      .sort((a, b) => b.total - a.total);
  }
}
