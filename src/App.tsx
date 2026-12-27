/**
 * Root React Game Shell: mounts the isolated WebGL canvas container once
 * and decouples 60 FPS Three.js rendering from HUD state updates.
 */
import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { AshfallEngine, type HudSnapshot } from './game/engine';

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<AshfallEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [contextLost, setContextLost] = useState(false);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const params = new URLSearchParams(window.location.search);
    const autostart = params.get('autostart') === '1';

    const engine = new AshfallEngine(
      container,
      (snap) => {
        setHud(snap);
      },
      autostart
    );
    engineRef.current = engine;

    const canvas = container.querySelector('canvas');
    const onLost = (e: Event) => {
      e.preventDefault();
      setContextLost(true);
    };
    const onRestored = () => {
      setContextLost(false);
    };
    canvas?.addEventListener('webglcontextlost', onLost);
    canvas?.addEventListener('webglcontextrestored', onRestored);

    return () => {
      canvas?.removeEventListener('webglcontextlost', onLost);
      canvas?.removeEventListener('webglcontextrestored', onRestored);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  return (
    <main className="relative w-full h-full overflow-hidden bg-[#08090c]">
      {/* Isolated WebGL canvas mount — React never re-renders or tears down this element */}
      <div ref={mountRef} className="absolute inset-0 w-full h-full" />

      {contextLost && (
        <div className="fixed inset-0 z-50 bg-[#08090c]/95 flex items-center justify-center p-6 text-center">
          <div>
            <h2 className="font-display text-2xl text-[#ece9e4]">Graphics Context Interrupted</h2>
            <p className="text-sm text-[#9a9690] mt-2">Waiting for WebGL2 to restore automatically...</p>
          </div>
        </div>
      )}

      {hud && (
        <GameHud
          hud={hud}
          onSelectCharacter={(id) => engineRef.current?.selectCharacter(id)}
          onAdvanceToPowerSelect={() => engineRef.current?.advanceToPowerSelect()}
          onBackToCharSelect={() => engineRef.current?.backToCharSelect()}
          onSelectSkill={(sk) => engineRef.current?.selectStartingSkill(sk)}
          onStart={() => engineRef.current?.startRun()}
          onPickLevelUp={(idx) => engineRef.current?.pickLevelUpCard(idx)}
          onTogglePause={() => engineRef.current?.togglePause()}
          onReturnCharSelect={() => engineRef.current?.returnToCharSelect()}
          onTriggerSuper={() => engineRef.current?.triggerSuper()}
          onSpawnBoss={() => engineRef.current?.spawnBossNow()}
          onToggleBloodMoon={() => engineRef.current?.toggleBloodMoon()}
          onCycleWeather={() => engineRef.current?.cycleWeather()}
          onToggleMute={() => engineRef.current?.toggleMute()}
          onTogglePhotoMode={() => engineRef.current?.togglePhotoMode()}
          onToggleTelemetry={() => engineRef.current?.toggleTelemetry()}
          onToggleMinimap={() => engineRef.current?.toggleMinimap()}
          onSetQuality={(q) => engineRef.current?.setQualityPreset(q)}
          onSetDeadzone={(dz) => engineRef.current?.setJoystickDeadzone(dz)}
          onSetAudioMix={(m) => engineRef.current?.setAudioMix(m)}
          onRerollSeed={(s) => engineRef.current?.rerollSeed(s)}
          onImportSave={(d) => engineRef.current?.applyImportedSave(d)}
          onVirtualStick={(dx, dy) => engineRef.current?.setVirtualJoystick(dx, dy)}
          onResetCamera={() => engineRef.current?.resetCameraView()}
        />
      )}
    </main>
  );
}
