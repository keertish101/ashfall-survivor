/**
 * Explicit Multi-Step Game HUD & UI Overlays:
 * BOOT -> CHAR_SELECT -> STARTING_POWER_SELECT -> PLAYING <-> LEVEL_UP_PICK -> PAUSED -> GAME_OVER
 * Zero backdrop-filter over WebGL (prevents software-GL stalls); attached portraits referenced directly.
 */
import React, { useRef, useState } from 'react';
import {
  Camera,
  CloudRain,
  Download,
  Flame,
  Map as MapIcon,
  Moon,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Skull,
  Upload,
  Volume2,
  VolumeX,
  Wind,
  X,
} from 'lucide-react';
import {
  ACTIVE_SKILLS,
  CHARACTERS,
  WORLD_CONFIG,
  ZOMBIE_REFERENCE_URL,
  type CharacterId,
  type QualityPreset,
} from '../game/config';
import type { HudSnapshot } from '../game/engine';
import { exportSaveJson, importSaveJson, resetSave, type AudioMixSettings, type SaveData } from '../game/storage';
import { SkillIcon, TitleEmblem } from './SvgAssets';

interface GameHudProps {
  hud: HudSnapshot;
  onSelectCharacter: (id: CharacterId) => void;
  onAdvanceToPowerSelect: () => void;
  onBackToCharSelect: () => void;
  onSelectSkill: (id: string) => void;
  onStart: () => void;
  onPickLevelUp: (index: number) => void;
  onTogglePause: () => void;
  onReturnCharSelect: () => void;
  onTriggerSuper: () => void;
  onSpawnBoss: () => void;
  onToggleBloodMoon: () => void;
  onCycleWeather: () => void;
  onToggleMute: () => void;
  onTogglePhotoMode: () => void;
  onToggleTelemetry: () => void;
  onToggleMinimap: () => void;
  onSetQuality: (q: QualityPreset) => void;
  onSetDeadzone: (dz: number) => void;
  onSetAudioMix: (partial: Partial<AudioMixSettings>) => void;
  onRerollSeed: (seed: string) => void;
  onImportSave: (data: SaveData) => void;
  onVirtualStick: (dx: number, dy: number) => void;
  onResetCamera: () => void;
}

export function GameHud({
  hud,
  onSelectCharacter,
  onAdvanceToPowerSelect,
  onBackToCharSelect,
  onSelectSkill,
  onStart,
  onPickLevelUp,
  onTogglePause,
  onReturnCharSelect,
  onTriggerSuper,
  onSpawnBoss,
  onToggleBloodMoon,
  onCycleWeather,
  onToggleMute,
  onTogglePhotoMode,
  onToggleTelemetry,
  onToggleMinimap,
  onSetQuality,
  onSetDeadzone,
  onSetAudioMix,
  onRerollSeed,
  onImportSave,
  onVirtualStick,
  onResetCamera,
}: GameHudProps) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [seedDraft, setSeedDraft] = useState(hud.seedCode);
  const [saveNotice, setSaveNotice] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Virtual joystick pointer state
  const stickBaseRef = useRef<HTMLDivElement>(null);
  const [stickKnob, setStickKnob] = useState({ x: 0, y: 0 });
  const stickActiveRef = useRef<number | null>(null);

  const char = CHARACTERS[hud.character];
  const superRadius = 27;
  const superCirc = 2 * Math.PI * superRadius;
  const superPct = hud.superActive
    ? hud.superRemaining / hud.superDuration
    : hud.superCooldownRemaining > 0
    ? 1 - hud.superCooldownRemaining / hud.superCooldown
    : 1;
  const superOffset = superCirc * (1 - Math.max(0, Math.min(1, superPct)));
  const hpPct = Math.max(0, Math.min(100, (hud.hp / Math.max(1, hud.maxHp)) * 100));
  const xpPct = Math.max(0, Math.min(100, (hud.xp / Math.max(1, hud.xpToNext)) * 100));

  function updateStick(clientX: number, clientY: number) {
    const el = stickBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    const maxR = rect.width * 0.42;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clamped = Math.min(maxR, dist);
    const nx = dist > 0.001 ? (dx / dist) * (clamped / maxR) : 0;
    const ny = dist > 0.001 ? (dy / dist) * (clamped / maxR) : 0;
    setStickKnob({ x: nx * maxR, y: ny * maxR });
    onVirtualStick(nx, ny);
  }

  function handleExport() {
    const blob = new Blob([exportSaveJson(hud.saveSnapshot)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `ashfall-save-${hud.seedCode}.json`;
    a.click();
    URL.revokeObjectURL(url);
    setSaveNotice('Save exported.');
    setTimeout(() => setSaveNotice(null), 2200);
  }

  function handleImportFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const parsed = importSaveJson(String(reader.result || ''));
      if (parsed) {
        onImportSave(parsed);
        setSeedDraft(parsed.seedCode);
        setSaveNotice('Save imported.');
      } else {
        setSaveNotice('Invalid JSON save.');
      }
      setTimeout(() => setSaveNotice(null), 2500);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  function handleResetSave() {
    const fresh = resetSave();
    onImportSave(fresh);
    setSeedDraft(fresh.seedCode);
    setSaveNotice('Reset to defaults.');
    setTimeout(() => setSaveNotice(null), 2200);
  }

  // ===== STEP 1: CHARACTER SELECT (never skipped on normal boot) =====
  if (hud.phase === 'CHAR_SELECT') {
    return (
      <div className="fixed inset-0 z-20 flex flex-col justify-between p-4 sm:p-8 pointer-events-none">
        {/* Top brand bar */}
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3 pointer-events-auto">
            <TitleEmblem />
            <div>
              <h1 className="font-display text-2xl sm:text-4xl font-semibold tracking-wider text-[#ece9e4] leading-none">
                ASHFALL
              </h1>
              <p className="font-ui text-xs tracking-[0.26em] uppercase text-[#c9c3b8] mt-1">
                Keero &amp; Annu · Wasteland Roguelite
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 pointer-events-auto">
            <a
              href="/ashfall-survivor-source.zip"
              download="ashfall-survivor-source.zip"
              className="px-2.5 h-9 rounded-sm bg-[#0c0e13]/90 border border-white/15 text-[#ece9e4] hover:border-[#d96b38] text-xs font-ui uppercase tracking-wider flex items-center gap-1.5"
              title="Download full project source (.zip)"
            >
              <Download className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Source .zip</span>
            </a>
            <button
              type="button"
              onClick={onCycleWeather}
              className="px-2.5 h-9 rounded-sm bg-[#0c0e13]/90 border border-white/15 text-[#ece9e4] hover:border-[#d96b38] text-xs font-ui uppercase tracking-wider flex items-center gap-1.5"
            >
              {hud.weather === 'rain' ? <CloudRain className="w-3.5 h-3.5" /> : hud.weather === 'ash' ? <Flame className="w-3.5 h-3.5 text-[#f0823c]" /> : <Wind className="w-3.5 h-3.5" />}
              <span className="hidden sm:inline">{hud.weather}</span>
            </button>
            <button
              type="button"
              onClick={onToggleMute}
              className="w-9 h-9 rounded-sm bg-[#0c0e13]/90 border border-white/15 text-[#ece9e4] hover:border-[#d96b38] flex items-center justify-center"
              aria-label="Toggle mute"
            >
              {hud.muted ? <VolumeX className="w-4 h-4 text-[#c22e3d]" /> : <Volume2 className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {/* Left-docked selection panel so live 3D hero stands unobstructed on the right */}
        <div className="max-w-md w-full bg-[#0c0e13]/92 border border-white/15 rounded-sm p-4 sm:p-5 pointer-events-auto shadow-2xl">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-lg tracking-wide text-[#ece9e4]">Choose Survivor</h2>
            <span className="font-mono-num text-[11px] uppercase tracking-wider text-[#8e8a84]">Step 1 of 2</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5 mb-3">
            {(['keero', 'annu'] as CharacterId[]).map((id) => {
              const c = CHARACTERS[id];
              const active = hud.character === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => onSelectCharacter(id)}
                  className={`p-2 rounded-sm border text-left transition-colors ${
                    active
                      ? 'bg-[#191d26] border-[#d96b38] ring-1 ring-[#d96b38]/40'
                      : 'bg-[#12151c] border-white/10 hover:border-white/30'
                  }`}
                >
                  <div className={`relative aspect-[4/3] w-full rounded-sm overflow-hidden mb-2 ${id === 'annu' ? 'bg-[#d4c8dc]' : 'bg-[#1a1614]'}`}>
                    <img
                      src={c.portraitUrl}
                      alt={c.name}
                      referrerPolicy="no-referrer"
                      className={`w-full h-full object-cover object-top ${id === 'annu' ? 'mix-blend-multiply brightness-95 contrast-105' : ''}`}
                    />
                    <div className="absolute inset-0 pointer-events-none bg-gradient-to-t from-[#0c0e13]/70 via-transparent to-transparent" />
                  </div>
                  <div className="font-display text-base text-[#ece9e4] leading-tight">{c.name}</div>
                  <div className="font-ui text-[11px] uppercase tracking-wider text-[#a5a09a]">{c.role}</div>
                  <div className="font-mono-num text-[10px] text-[#9b958e] mt-1">
                    HP {c.maxHp} · SPD {c.moveSpeed} · ARM {c.armor}
                  </div>
                </button>
              );
            })}
          </div>

          <p className="text-xs text-[#c2bcb2] leading-relaxed mb-3 border-l-2 border-[#d96b38] pl-2.5">
            <strong className="text-[#ece9e4]">{char.superName}:</strong> {char.superSummary}
          </p>

          {/* Compact enemy intel swatch using attached Shambler reference */}
          <div className="flex items-center gap-2.5 bg-[#12151c] border border-white/10 rounded-sm p-2 mb-4">
            <div className="w-10 h-10 rounded-sm bg-[#8a9478] overflow-hidden shrink-0">
              <img
                src={ZOMBIE_REFERENCE_URL}
                alt="Shambler Horde"
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover mix-blend-multiply brightness-95"
              />
            </div>
            <div className="min-w-0">
              <div className="font-ui text-[11px] uppercase tracking-wider text-[#b6c656]">Active Threat Roster</div>
              <div className="text-[11px] text-[#9b958e] truncate">Shambler, Sprinter, Brute, Spitter, Stalker &amp; Ash Colossus</div>
            </div>
          </div>

          <button
            type="button"
            onClick={onAdvanceToPowerSelect}
            data-next="true"
            className="w-full py-2.5 rounded-sm bg-[#d96b38] hover:bg-[#e57a46] text-[#0c0d10] font-ui font-bold uppercase tracking-[0.18em] text-sm transition-colors"
          >
            Next · Select Starting Power
          </button>
        </div>
      </div>
    );
  }

  // ===== STEP 2: STARTING POWER SELECT (12 Active Skills, never skipped) =====
  if (hud.phase === 'STARTING_POWER_SELECT') {
    return (
      <div className="fixed inset-0 z-20 flex items-center justify-center p-4 bg-[#07090d]/72 pointer-events-auto">
        <div className="max-w-3xl w-full bg-[#0c0e13]/96 border border-white/15 rounded-sm p-4 sm:p-6 shadow-2xl">
          <div className="flex items-center justify-between gap-3 mb-4">
            <div className="flex items-center gap-3">
              <img
                src={char.portraitUrl}
                alt={char.name}
                referrerPolicy="no-referrer"
                className="w-11 h-11 rounded-sm object-cover object-top border border-white/20"
              />
              <div>
                <h2 className="font-display text-xl sm:text-2xl text-[#ece9e4] leading-none">
                  Choose Starting Power
                </h2>
                <p className="font-ui text-xs uppercase tracking-[0.2em] text-[#9b958e] mt-1">
                  Step 2 of 2 · {char.name} · 12 Active Weapons
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={onBackToCharSelect}
              className="px-3 py-1.5 rounded-sm border border-white/15 text-[#c2bcb2] hover:text-white text-xs font-ui uppercase tracking-wider"
            >
              Back
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2 mb-5">
            {ACTIVE_SKILLS.map((sk) => {
              const selected = hud.startingSkill === sk.id;
              return (
                <button
                  key={sk.id}
                  type="button"
                  onClick={() => onSelectSkill(sk.id)}
                  className={`p-2.5 rounded-sm border text-left transition-colors ${
                    selected
                      ? 'bg-[#1a1f29] border-[#d96b38] ring-1 ring-[#d96b38]/40'
                      : 'bg-[#12151c] border-white/10 hover:border-white/30'
                  }`}
                >
                  <div className="flex items-center gap-2 mb-1">
                    <SkillIcon element={sk.element} color={sk.color} className="w-4 h-4 shrink-0" />
                    <span className="font-ui text-xs font-semibold text-[#ece9e4] truncate">{sk.name}</span>
                  </div>
                  <div className="text-[11px] text-[#969089] truncate">{sk.role}</div>
                  <div className="font-mono-num text-[10px] text-[#7c7872] mt-1">
                    DMG {sk.baseDamage} · {sk.cooldown.toFixed(1)}s
                  </div>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
            <div className="font-mono-num text-[11px] text-[#9b958e]">
              Seed <span className="text-[#ece9e4]">{hud.seedCode}</span> · Best {hud.bestKills} kills
            </div>
            <button
              type="button"
              onClick={onStart}
              data-start="true"
              className="px-8 py-2.5 rounded-sm bg-[#d96b38] hover:bg-[#e57a46] text-[#0c0d10] font-ui font-bold uppercase tracking-[0.2em] text-sm transition-colors"
            >
              Start Run
            </button>
          </div>
        </div>
      </div>
    );
  }

  // ===== PHOTO MODE =====
  if (hud.photoMode) {
    return (
      <div className="fixed bottom-4 right-4 z-30">
        <button
          type="button"
          onClick={onTogglePhotoMode}
          className="px-3 py-2 rounded-sm bg-[#0c0e13]/92 border border-white/20 text-[#ece9e4] text-xs font-ui uppercase tracking-wider flex items-center gap-1.5"
        >
          <Camera className="w-3.5 h-3.5" />
          Exit Photo Mode (H)
        </button>
      </div>
    );
  }

  // ===== MAIN PLAYING HUD + LEVEL-UP + PAUSE + GAME OVER =====
  return (
    <div className="fixed inset-0 z-20 pointer-events-none select-none overflow-hidden">
      {/* Projected world-space floating damage numbers */}
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        {hud.floatingNumbers.map((f) => (
          <div
            key={f.id}
            style={{
              left: `${f.x}px`,
              top: `${f.y}px`,
              color: f.color,
              opacity: f.alpha,
              transform: 'translate(-50%, -50%)',
            }}
            className={`absolute font-mono-num font-bold leading-none drop-shadow-[0_1px_2px_rgba(0,0,0,0.95)] ${
              f.isCrit ? 'text-base sm:text-lg' : 'text-xs sm:text-sm'
            }`}
          >
            {f.text}
          </div>
        ))}
      </div>

      {/* Unified non-overlapping top HUD row */}
      <div className="fixed top-2.5 inset-x-2.5 flex items-start justify-between gap-2 pointer-events-none">
        {/* Top-left Survivor & XP/HP bars */}
        <div className="bg-[#0c0e13]/90 border border-white/15 rounded-sm p-1.5 sm:p-2 flex items-center gap-2 min-w-0 max-w-[66vw] sm:max-w-xs pointer-events-auto">
          <img
            src={char.portraitUrl}
            alt={char.name}
            referrerPolicy="no-referrer"
            className="hidden sm:block w-10 h-10 rounded-sm object-cover object-top border border-white/15 shrink-0"
          />
          <div className="flex-1 min-w-[125px] sm:min-w-[175px]">
            <div className="flex items-center justify-between gap-2 text-[11px] font-mono-num leading-none mb-1">
              <span className="font-ui font-semibold text-[#ece9e4] uppercase tracking-wider truncate">
                {char.name} · Lv {hud.level}
              </span>
              <span className="text-[#d96b38] font-bold">{hud.timerText}</span>
            </div>
            <div className="h-2 w-full bg-[#1a1d24] rounded-xs overflow-hidden mb-1">
              <div className="h-full bg-[#c22e3d] transition-all duration-100" style={{ width: `${hpPct}%` }} />
            </div>
            <div className="h-1.5 w-full bg-[#1a1d24] rounded-xs overflow-hidden mb-1">
              <div className="h-full bg-[#56d8ff] transition-all duration-100" style={{ width: `${xpPct}%` }} />
            </div>
            <div className="flex items-center justify-between text-[10px] font-mono-num text-[#a6a09a]">
              <span>HP {hud.hp}/{hud.maxHp}</span>
              <span>K {hud.kills}</span>
              {hud.comboCount >= 3 && (
                <span className="text-[#ffd166] font-bold">{hud.comboCount}×</span>
              )}
            </div>
          </div>
        </div>

        {/* Top-right utility buttons */}
        <div className="flex items-center gap-1 sm:gap-1.5 pointer-events-auto shrink-0">
          <button
            type="button"
            onClick={onToggleBloodMoon}
            title="Toggle Blood Moon"
            className={`w-8 h-8 sm:w-9 sm:h-9 rounded-sm border flex items-center justify-center ${
              hud.bloodMoon
                ? 'bg-[#3d1118] border-[#c22e3d] text-[#ff7380]'
                : 'bg-[#0c0e13]/90 border-white/15 text-[#ece9e4] hover:border-[#c22e3d]'
            }`}
          >
            <Moon className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          <button
            type="button"
            onClick={onCycleWeather}
            title="Cycle Weather"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-sm bg-[#0c0e13]/90 border border-white/15 text-[#ece9e4] hover:border-[#d96b38] flex items-center justify-center"
          >
            {hud.weather === 'rain' ? <CloudRain className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : hud.weather === 'ash' ? <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#f0823c]" /> : <Wind className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            title="Mute"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-sm bg-[#0c0e13]/90 border border-white/15 text-[#ece9e4] hover:border-[#d96b38] flex items-center justify-center"
          >
            {hud.muted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-[#c22e3d]" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            title="Settings"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-sm bg-[#0c0e13]/90 border border-white/15 text-[#ece9e4] hover:border-[#d96b38] flex items-center justify-center"
          >
            <Settings className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
          </button>
          <button
            type="button"
            onClick={onTogglePause}
            title="Pause"
            className="w-8 h-8 sm:w-9 sm:h-9 rounded-sm bg-[#0c0e13]/90 border border-white/15 text-[#ece9e4] hover:border-[#d96b38] flex items-center justify-center"
          >
            {hud.phase === 'PAUSED' ? <Play className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Pause className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
          </button>
        </div>
      </div>

      {/* Boss HP bar (center-top when Ash Colossus is active) */}
      {hud.bossActive && (
        <div className="fixed top-20 sm:top-4 left-1/2 -translate-x-1/2 w-[84vw] max-w-md bg-[#0c0e13]/92 border border-[#c22e3d] rounded-sm p-2">
          <div className="flex items-center justify-between text-xs font-ui uppercase tracking-wider text-[#ff8591] mb-1">
            <span className="flex items-center gap-1.5">
              <Skull className="w-3.5 h-3.5" />
              {hud.bossName}
            </span>
            <span className="font-mono-num">{hud.bossHp}/{hud.bossMaxHp}</span>
          </div>
          <div className="h-2.5 w-full bg-[#1f1216] rounded-xs overflow-hidden">
            <div
              className="h-full bg-[#c22e3d] transition-all duration-150"
              style={{ width: `${Math.max(0, Math.min(100, (hud.bossHp / Math.max(1, hud.bossMaxHp)) * 100))}%` }}
            />
          </div>
        </div>
      )}

      {/* Owned Active & Evolution synergy strip (below top-left HUD) */}
      {hud.ownedActives.length > 0 && (
        <div className="fixed top-[84px] sm:top-[78px] left-2.5 flex flex-wrap gap-1 max-w-[68vw] sm:max-w-sm">
          {hud.ownedActives.map((a) => (
            <div
              key={a.id}
              className={`px-1.5 py-0.5 rounded-xs border text-[10px] font-mono-num leading-tight ${
                a.evolved
                  ? 'bg-[#2a1924]/95 border-[#e86ca8] text-[#ffd4ea]'
                  : 'bg-[#0c0e13]/88 border-white/15 text-[#d4cfc7]'
              }`}
            >
              <span style={{ color: a.color }}>●</span> {a.name} {a.evolved ? 'EVO' : `L${a.level}`}
            </div>
          ))}
        </div>
      )}

      {/* Transient combat/event banner */}
      {hud.bannerText && (
        <div className="fixed top-28 left-1/2 -translate-x-1/2 px-4 py-1.5 rounded-sm bg-[#0c0e13]/92 border border-[#d96b38]/60 text-[#ece9e4] font-ui text-xs sm:text-sm uppercase tracking-[0.18em] whitespace-nowrap shadow-lg">
          {hud.bannerText}
        </div>
      )}

      {/* Telemetry overlay (opt-in from Settings) */}
      {hud.showTelemetry && (
        <div className="fixed top-28 right-2.5 bg-[#0c0e13]/90 border border-white/15 rounded-sm p-2 font-mono-num text-[10px] text-[#c2bcb2] space-y-0.5">
          <div>FPS {hud.telemetry.fps} · {hud.effectiveQualityLabel} {hud.telemetry.isSoftwareGl ? '(SW)' : '(GPU)'}</div>
          <div>Draws {hud.telemetry.drawCalls} · Tris {hud.telemetry.triangles}</div>
          <div>Enemies {hud.telemetry.enemiesActive} · Parts {hud.telemetry.particlesActive}</div>
          <div>Grid {hud.telemetry.gridItems} / {hud.telemetry.gridCells}c</div>
        </div>
      )}

      {/* Bottom-left: Radar minimap on desktop + virtual joystick on mobile */}
      <div className="fixed bottom-3 left-3 flex items-end gap-3 pointer-events-none">
        {hud.showMinimap && (
          <div className="hidden sm:block w-28 h-28 rounded-full bg-[#0c0e13]/88 border border-white/20 relative overflow-hidden">
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-16 h-16 rounded-full border border-white/10" />
            </div>
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-1.5 h-1.5 rounded-full bg-[#ece9e4]" />
            </div>
            {hud.minimapBlips.map((b, idx) => {
              const rx = (b.x - hud.heroX) / 56;
              const rz = (b.z - hud.heroZ) / 56;
              if (rx * rx + rz * rz > 0.92) return null;
              const color =
                b.kind === 'boss'
                  ? '#ff2e4c'
                  : b.kind === 'elite'
                  ? '#ffd166'
                  : b.kind === 'pod'
                  ? '#78c982'
                  : b.kind === 'barrel'
                  ? '#f07838'
                  : b.kind === 'poi'
                  ? '#64a2ff'
                  : '#a8444a';
              return (
                <div
                  key={idx}
                  style={{
                    left: `${50 + rx * 44}%`,
                    top: `${50 + rz * 44}%`,
                    backgroundColor: color,
                  }}
                  className={`absolute rounded-full -translate-x-1/2 -translate-y-1/2 ${
                    b.kind === 'boss' ? 'w-2.5 h-2.5' : b.kind === 'poi' ? 'w-2 h-2' : 'w-1.5 h-1.5'
                  }`}
                />
              );
            })}
          </div>
        )}

        {/* Mobile virtual thumbstick */}
        <div
          ref={stickBaseRef}
          onPointerDown={(e) => {
            stickActiveRef.current = e.pointerId;
            (e.currentTarget as HTMLDivElement).setPointerCapture(e.pointerId);
            updateStick(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (stickActiveRef.current !== e.pointerId) return;
            updateStick(e.clientX, e.clientY);
          }}
          onPointerUp={() => {
            stickActiveRef.current = null;
            setStickKnob({ x: 0, y: 0 });
            onVirtualStick(0, 0);
          }}
          onPointerCancel={() => {
            stickActiveRef.current = null;
            setStickKnob({ x: 0, y: 0 });
            onVirtualStick(0, 0);
          }}
          className="sm:hidden w-24 h-24 rounded-full bg-[#0c0e13]/72 border border-white/25 relative pointer-events-auto touch-none"
        >
          <div
            style={{ transform: `translate(calc(-50% + ${stickKnob.x}px), calc(-50% + ${stickKnob.y}px))` }}
            className="absolute left-1/2 top-1/2 w-10 h-10 rounded-full bg-[#d96b38]/85 border border-white/40"
          />
        </div>
      </div>

      {/* Bottom-right: Super 10s countdown ring + Overclock tier */}
      <div className="fixed bottom-3 right-3 flex items-end gap-2 pointer-events-auto">
        <button
          type="button"
          onClick={onTriggerSuper}
          disabled={!hud.superReady && !hud.superActive}
          className="relative w-16 h-16 sm:w-[70px] sm:h-[70px] rounded-full bg-[#0c0e13]/92 border border-white/20 flex items-center justify-center active:scale-95 transition-transform"
          title={`${char.superName} (Space / E)`}
        >
          <svg viewBox="0 0 64 64" className="absolute inset-0 w-full h-full -rotate-90">
            <circle cx="32" cy="32" r={superRadius} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="4" />
            <circle
              cx="32"
              cy="32"
              r={superRadius}
              fill="none"
              stroke={hud.superActive ? '#ffd166' : hud.superReady ? char.superColor : '#6e6a65'}
              strokeWidth="4"
              strokeDasharray={superCirc}
              strokeDashoffset={superOffset}
              strokeLinecap="round"
            />
          </svg>
          <div className="text-center leading-none">
            <div className="font-mono-num text-xs font-bold text-[#ece9e4]">
              {hud.superActive
                ? `${Math.ceil(hud.superRemaining)}s`
                : hud.superCooldownRemaining > 0
                ? `${Math.ceil(hud.superCooldownRemaining)}`
                : 'MAX'}
            </div>
            <div className="font-ui text-[9px] uppercase tracking-wider text-[#9b958e] mt-0.5">
              T{hud.overclockTier}
            </div>
          </div>
        </button>
      </div>

      {/* ===== LEVEL-UP 3-CARD PICK MODAL ===== */}
      {hud.phase === 'LEVEL_UP_PICK' && (
        <div className="fixed inset-0 z-40 bg-[#07090d]/82 flex items-center justify-center p-4 pointer-events-auto">
          <div className="max-w-2xl w-full bg-[#0c0e13] border border-[#d96b38]/60 rounded-sm p-5 shadow-2xl">
            <div className="text-center mb-4">
              <div className="font-ui text-xs uppercase tracking-[0.26em] text-[#ffd166]">Level {hud.level} Reached</div>
              <h2 className="font-display text-2xl text-[#ece9e4] mt-1">Choose Upgrade</h2>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {hud.levelUpCards.map((card, i) => (
                <button
                  key={card.id}
                  type="button"
                  onClick={() => onPickLevelUp(i)}
                  className={`p-4 rounded-sm border text-left transition-transform hover:-translate-y-0.5 ${
                    card.kind === 'evolution'
                      ? 'bg-[#21131e] border-[#e86ca8] ring-1 ring-[#e86ca8]/50'
                      : 'bg-[#12161f] border-white/15 hover:border-[#d96b38]'
                  }`}
                >
                  <div className="flex items-center justify-between text-[10px] font-mono-num uppercase tracking-wider mb-2">
                    <span style={{ color: card.color }}>{card.kind}</span>
                    <span className="text-[#8e8a84]">[{i + 1}]</span>
                  </div>
                  <div className="font-display text-base text-[#ece9e4] mb-1.5">{card.name}</div>
                  <div className="text-xs text-[#b5afa6] leading-relaxed">{card.subtitle}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* ===== PAUSED MODAL ===== */}
      {hud.phase === 'PAUSED' && (
        <div className="fixed inset-0 z-40 bg-[#07090d]/78 flex items-center justify-center p-4 pointer-events-auto">
          <div className="max-w-sm w-full bg-[#0c0e13] border border-white/20 rounded-sm p-6 text-center space-y-3 shadow-2xl">
            <h2 className="font-display text-2xl text-[#ece9e4] tracking-wider">PAUSED</h2>
            <p className="font-mono-num text-xs text-[#9b958e]">
              {hud.timerText} · Lv {hud.level} · {hud.kills} Kills
            </p>
            <button
              type="button"
              onClick={onTogglePause}
              className="w-full py-2.5 rounded-sm bg-[#d96b38] hover:bg-[#e57a46] text-[#0c0d10] font-ui font-bold uppercase tracking-widest text-sm"
            >
              Resume
            </button>
            <button
              type="button"
              onClick={onStart}
              className="w-full py-2 rounded-sm bg-[#161a24] border border-white/15 text-[#ece9e4] font-ui uppercase tracking-widest text-xs hover:border-white/35"
            >
              Restart Run
            </button>
            <button
              type="button"
              onClick={onReturnCharSelect}
              className="w-full py-2 rounded-sm border border-white/15 text-[#a6a09a] font-ui uppercase tracking-widest text-xs hover:text-white"
            >
              Character Select
            </button>
          </div>
        </div>
      )}

      {/* ===== GAME OVER / RUN SUMMARY ===== */}
      {hud.phase === 'GAME_OVER' && (
        <div className="fixed inset-0 z-40 bg-[#07090d]/85 flex items-center justify-center p-4 pointer-events-auto">
          <div className="max-w-lg w-full bg-[#0c0e13] border border-[#c22e3d]/70 rounded-sm p-5 sm:p-6 shadow-2xl">
            <h2 className="font-display text-3xl text-[#ece9e4] text-center tracking-wider">RUN ENDED</h2>
            <div className="grid grid-cols-3 gap-2 my-4 text-center">
              <div className="bg-[#131720] border border-white/10 rounded-sm p-2">
                <div className="font-mono-num text-lg text-[#ece9e4]">{hud.timerText}</div>
                <div className="text-[10px] font-ui uppercase tracking-wider text-[#9b958e]">Survived</div>
              </div>
              <div className="bg-[#131720] border border-white/10 rounded-sm p-2">
                <div className="font-mono-num text-lg text-[#d96b38]">{hud.kills}</div>
                <div className="text-[10px] font-ui uppercase tracking-wider text-[#9b958e]">Kills</div>
              </div>
              <div className="bg-[#131720] border border-white/10 rounded-sm p-2">
                <div className="font-mono-num text-lg text-[#ffd166]">{hud.maxCombo}×</div>
                <div className="text-[10px] font-ui uppercase tracking-wider text-[#9b958e]">Best Combo</div>
              </div>
            </div>

            {hud.dpsBreakdown.length > 0 && (
              <div className="bg-[#12151d] border border-white/10 rounded-sm p-3 mb-4 max-h-44 overflow-y-auto">
                <div className="font-ui text-[11px] uppercase tracking-wider text-[#9b958e] mb-2">DPS Breakdown</div>
                <div className="space-y-1.5">
                  {hud.dpsBreakdown.slice(0, 8).map((row) => (
                    <div key={row.label} className="flex items-center justify-between text-xs font-mono-num">
                      <span className="text-[#d8d2c8] truncate pr-2">{row.label}</span>
                      <span className="text-[#a5a09a] shrink-0">
                        {row.total.toLocaleString()} ({row.dps}/s)
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex gap-2.5">
              <button
                type="button"
                onClick={onStart}
                data-start="true"
                className="flex-1 py-2.5 rounded-sm bg-[#d96b38] hover:bg-[#e57a46] text-[#0c0d10] font-ui font-bold uppercase tracking-widest text-sm"
              >
                Play Again
              </button>
              <button
                type="button"
                onClick={onReturnCharSelect}
                className="px-4 py-2.5 rounded-sm border border-white/20 text-[#ece9e4] font-ui uppercase tracking-widest text-xs hover:border-white/40"
              >
                Survivors
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== SETTINGS DRAWER ===== */}
      {settingsOpen && (
        <div className="fixed inset-0 z-50 bg-[#07090d]/70 flex justify-end pointer-events-auto">
          <div className="w-full max-w-xs h-full bg-[#0c0e13] border-l border-white/15 p-4 overflow-y-auto flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-lg text-[#ece9e4]">Settings</h3>
              <button type="button" onClick={() => setSettingsOpen(false)} className="p-1 text-[#9b958e] hover:text-white">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div>
              <div className="font-ui text-xs uppercase tracking-wider text-[#9b958e] mb-1.5">Quality Preset</div>
              <div className="grid grid-cols-4 gap-1">
                {(['auto', 'low', 'medium', 'high'] as QualityPreset[]).map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => onSetQuality(q)}
                    className={`py-1.5 rounded-xs text-[11px] font-ui uppercase border ${
                      hud.qualityPreset === q ? 'bg-[#d96b38] text-[#0c0d10] border-[#d96b38] font-bold' : 'bg-[#131720] text-[#c2bcb2] border-white/10'
                    }`}
                  >
                    {q}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="font-ui text-xs uppercase tracking-wider text-[#9b958e]">Audio Mixer</div>
              {(['master', 'sfx', 'weather', 'alerts'] as const).map((k) => (
                <label key={k} className="block text-xs text-[#c2bcb2]">
                  <div className="flex justify-between mb-0.5 capitalize">
                    <span>{k}</span>
                    <span className="font-mono-num">{Math.round(hud.audio[k] * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={hud.audio[k]}
                    onChange={(e) => onSetAudioMix({ [k]: Number(e.target.value) })}
                    className="w-full"
                  />
                </label>
              ))}
            </div>

            <label className="block text-xs text-[#c2bcb2]">
              <div className="flex justify-between mb-0.5">
                <span>Joystick Deadzone</span>
                <span className="font-mono-num">{hud.joystickDeadzone.toFixed(2)}</span>
              </div>
              <input
                type="range"
                min={0.05}
                max={0.4}
                step={0.01}
                value={hud.joystickDeadzone}
                onChange={(e) => onSetDeadzone(Number(e.target.value))}
                className="w-full"
              />
            </label>

            <div className="grid grid-cols-2 gap-1.5">
              <button type="button" onClick={onToggleMinimap} className="py-1.5 rounded-xs bg-[#131720] border border-white/15 text-xs text-[#ece9e4] flex items-center justify-center gap-1">
                <MapIcon className="w-3.5 h-3.5" /> Minimap
              </button>
              <button type="button" onClick={onToggleTelemetry} className="py-1.5 rounded-xs bg-[#131720] border border-white/15 text-xs text-[#ece9e4]">
                Telemetry
              </button>
              <button type="button" onClick={onTogglePhotoMode} className="py-1.5 rounded-xs bg-[#131720] border border-white/15 text-xs text-[#ece9e4]">
                Photo (H)
              </button>
              <button type="button" onClick={onResetCamera} className="py-1.5 rounded-xs bg-[#131720] border border-white/15 text-xs text-[#ece9e4]">
                Reset Cam
              </button>
            </div>

            <div className="border-t border-white/10 pt-3 space-y-2">
              <div className="font-ui text-xs uppercase tracking-wider text-[#9b958e]">Encounter Triggers</div>
              <div className="grid grid-cols-2 gap-1.5">
                <button type="button" onClick={() => { onToggleBloodMoon(); setSettingsOpen(false); }} className="py-1.5 rounded-xs bg-[#2c1218] border border-[#c22e3d]/60 text-xs text-[#ff8591]">
                  Blood Moon
                </button>
                <button type="button" onClick={() => { onSpawnBoss(); setSettingsOpen(false); }} className="py-1.5 rounded-xs bg-[#2c1218] border border-[#c22e3d]/60 text-xs text-[#ff8591]">
                  Spawn Boss
                </button>
              </div>
            </div>

            <div className="border-t border-white/10 pt-3 space-y-2">
              <div className="font-ui text-xs uppercase tracking-wider text-[#9b958e]">Run Seed</div>
              <div className="flex gap-1.5">
                <input
                  value={seedDraft}
                  onChange={(e) => setSeedDraft(e.target.value.toUpperCase())}
                  maxLength={10}
                  className="flex-1 bg-[#131720] border border-white/15 rounded-xs px-2 py-1 text-xs font-mono-num text-[#ece9e4]"
                />
                <button
                  type="button"
                  onClick={() => onRerollSeed(seedDraft)}
                  className="px-2.5 rounded-xs bg-[#d96b38] text-[#0c0d10] text-xs font-bold"
                >
                  Apply
                </button>
              </div>
            </div>

            <div className="border-t border-white/10 pt-3 space-y-1.5">
              <div className="font-ui text-xs uppercase tracking-wider text-[#9b958e]">Save Data</div>
              <div className="grid grid-cols-3 gap-1.5">
                <button type="button" onClick={handleExport} className="py-1.5 rounded-xs bg-[#131720] border border-white/15 text-[11px] text-[#ece9e4] flex items-center justify-center gap-1">
                  <Download className="w-3 h-3" /> Export
                </button>
                <button type="button" onClick={() => fileInputRef.current?.click()} className="py-1.5 rounded-xs bg-[#131720] border border-white/15 text-[11px] text-[#ece9e4] flex items-center justify-center gap-1">
                  <Upload className="w-3 h-3" /> Import
                </button>
                <button type="button" onClick={handleResetSave} className="py-1.5 rounded-xs bg-[#2c1218] border border-[#c22e3d]/50 text-[11px] text-[#ff8591] flex items-center justify-center gap-1">
                  <RotateCcw className="w-3 h-3" /> Reset
                </button>
              </div>
              <input ref={fileInputRef} type="file" accept="application/json" onChange={handleImportFile} className="hidden" />
              {saveNotice && <div className="text-[11px] text-[#78c982]">{saveNotice}</div>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
