/**
 * Crash-safe localStorage persistence for settings, seed, meta-progression,
 * and JSON export / import / reset.
 */
import type { CharacterId, QualityPreset, WeatherMode } from './config';
import { generateSeedCode } from './rules';

const STORAGE_KEY = 'ashfall_survivor_save_v1';

export interface AudioMixSettings {
  master: number;
  sfx: number;
  weather: number;
  alerts: number;
  muted: boolean;
}

export interface SaveData {
  version: number;
  selectedCharacter: CharacterId;
  selectedStartingSkill: string;
  qualityPreset: QualityPreset;
  weatherMode: WeatherMode;
  joystickDeadzone: number;
  showTelemetry: boolean;
  showMinimap: boolean;
  seedCode: string;
  audio: AudioMixSettings;
  bestSurvivalSec: number;
  bestKills: number;
  totalRuns: number;
  totalCratesBroken: number;
  gold: number;
}

export function createDefaultSave(): SaveData {
  return {
    version: 1,
    selectedCharacter: 'keero',
    selectedStartingSkill: 'boomerang',
    qualityPreset: 'auto',
    weatherMode: 'rain',
    joystickDeadzone: 0.14,
    showTelemetry: false,
    showMinimap: true,
    seedCode: generateSeedCode(),
    audio: {
      master: 0.72,
      sfx: 0.85,
      weather: 0.48,
      alerts: 0.8,
      muted: false,
    },
    bestSurvivalSec: 0,
    bestKills: 0,
    totalRuns: 0,
    totalCratesBroken: 0,
    gold: 0,
  };
}

function clamp01(v: unknown, fallback: number): number {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return Math.max(0, Math.min(1, n));
}

export function sanitizeSave(raw: unknown): SaveData {
  const base = createDefaultSave();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Record<string, unknown>;
  const audioRaw = (r.audio && typeof r.audio === 'object' ? r.audio : {}) as Record<string, unknown>;

  return {
    version: 1,
    selectedCharacter: r.selectedCharacter === 'annu' ? 'annu' : 'keero',
    selectedStartingSkill: typeof r.selectedStartingSkill === 'string' && r.selectedStartingSkill.length > 0 ? r.selectedStartingSkill : base.selectedStartingSkill,
    qualityPreset:
      r.qualityPreset === 'low' || r.qualityPreset === 'medium' || r.qualityPreset === 'high' || r.qualityPreset === 'auto'
        ? r.qualityPreset
        : 'auto',
    weatherMode: r.weatherMode === 'ash' || r.weatherMode === 'fog' || r.weatherMode === 'rain' ? r.weatherMode : 'rain',
    joystickDeadzone: Math.max(0.05, Math.min(0.4, typeof r.joystickDeadzone === 'number' ? r.joystickDeadzone : 0.14)),
    showTelemetry: Boolean(r.showTelemetry),
    showMinimap: typeof r.showMinimap === 'boolean' ? r.showMinimap : true,
    seedCode: typeof r.seedCode === 'string' && /^[A-Z0-9]{4,10}$/i.test(r.seedCode.trim()) ? r.seedCode.trim().toUpperCase() : base.seedCode,
    audio: {
      master: clamp01(audioRaw.master, base.audio.master),
      sfx: clamp01(audioRaw.sfx, base.audio.sfx),
      weather: clamp01(audioRaw.weather, base.audio.weather),
      alerts: clamp01(audioRaw.alerts, base.audio.alerts),
      muted: Boolean(audioRaw.muted),
    },
    bestSurvivalSec: typeof r.bestSurvivalSec === 'number' && Number.isFinite(r.bestSurvivalSec) ? Math.max(0, r.bestSurvivalSec) : 0,
    bestKills: typeof r.bestKills === 'number' && Number.isFinite(r.bestKills) ? Math.max(0, Math.floor(r.bestKills)) : 0,
    totalRuns: typeof r.totalRuns === 'number' && Number.isFinite(r.totalRuns) ? Math.max(0, Math.floor(r.totalRuns)) : 0,
    totalCratesBroken: typeof r.totalCratesBroken === 'number' && Number.isFinite(r.totalCratesBroken) ? Math.max(0, Math.floor(r.totalCratesBroken)) : 0,
    gold: typeof r.gold === 'number' && Number.isFinite(r.gold) ? Math.max(0, Math.floor(r.gold)) : 0,
  };
}

export function loadSave(): SaveData {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultSave();
    return sanitizeSave(JSON.parse(raw));
  } catch {
    return createDefaultSave();
  }
}

export function persistSave(data: SaveData): void {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  } catch {
    // Storage quota or private browsing — stay crash-safe.
  }
}

export function exportSaveJson(data: SaveData): string {
  return JSON.stringify(data, null, 2);
}

export function importSaveJson(jsonText: string): SaveData | null {
  try {
    const parsed = JSON.parse(jsonText);
    if (!parsed || typeof parsed !== 'object') return null;
    const sanitized = sanitizeSave(parsed);
    persistSave(sanitized);
    return sanitized;
  } catch {
    return null;
  }
}

export function resetSave(): SaveData {
  const fresh = createDefaultSave();
  persistSave(fresh);
  return fresh;
}
