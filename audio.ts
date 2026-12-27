/**
 * Procedural Web Audio API Sound Engine & Mixer.
 * Buses: Master -> SFX, Weather (dynamic filtered noise), Alerts (Blood Moon siren / Super cue).
 */
import type { AudioMixSettings } from './storage';

export class ProceduralAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private weatherGain: GainNode | null = null;
  private alertGain: GainNode | null = null;
  private weatherFilter: BiquadFilterNode | null = null;
  private weatherSource: AudioBufferSourceNode | null = null;
  private unlocked = false;
  private settings: AudioMixSettings;
  private bloodMoonDuck = 1.0;

  constructor(initial: AudioMixSettings) {
    this.settings = { ...initial };
  }

  public unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      this.ctx = ctx;

      this.masterGain = ctx.createGain();
      this.sfxGain = ctx.createGain();
      this.weatherGain = ctx.createGain();
      this.alertGain = ctx.createGain();

      this.sfxGain.connect(this.masterGain);
      this.weatherGain.connect(this.masterGain);
      this.alertGain.connect(this.masterGain);
      this.masterGain.connect(ctx.destination);

      // Continuous procedural weather bed (rain / wind / ash)
      const len = ctx.sampleRate * 2;
      const noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = noiseBuf.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < len; i++) {
        const white = Math.random() * 2 - 1;
        data[i] = (lastOut + 0.04 * white) / 1.04;
        lastOut = data[i];
        data[i] *= 2.8;
      }

      const src = ctx.createBufferSource();
      src.buffer = noiseBuf;
      src.loop = true;

      this.weatherFilter = ctx.createBiquadFilter();
      this.weatherFilter.type = 'bandpass';
      this.weatherFilter.frequency.value = 950;
      this.weatherFilter.Q.value = 0.7;

      src.connect(this.weatherFilter);
      this.weatherFilter.connect(this.weatherGain);
      src.start();
      this.weatherSource = src;

      this.unlocked = true;
      this.applySettings(this.settings);
    } catch {
      // Headless or restricted browser — remain silent cleanly.
    }
  }

  public applySettings(next: AudioMixSettings): void {
    this.settings = { ...next };
    if (!this.ctx || !this.masterGain || !this.sfxGain || !this.weatherGain || !this.alertGain) return;
    const now = this.ctx.currentTime;
    const m = next.muted ? 0 : next.master;
    this.masterGain.gain.setTargetAtTime(m, now, 0.04);
    this.sfxGain.gain.setTargetAtTime(next.sfx, now, 0.04);
    this.weatherGain.gain.setTargetAtTime(next.weather * 0.22 * this.bloodMoonDuck, now, 0.08);
    this.alertGain.gain.setTargetAtTime(next.alerts, now, 0.04);
  }

  public setWeatherMode(mode: 'rain' | 'ash' | 'fog', bloodMoon: boolean): void {
    if (!this.ctx || !this.weatherFilter) return;
    const now = this.ctx.currentTime;
    const targetFreq = mode === 'rain' ? 1400 : mode === 'ash' ? 420 : 280;
    this.weatherFilter.frequency.setTargetAtTime(bloodMoon ? targetFreq * 0.68 : targetFreq, now, 0.35);
    this.bloodMoonDuck = bloodMoon ? 0.75 : 1.0;
    this.applySettings(this.settings);
  }

  public playFootstep(heavy = false): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    const pitch = (heavy ? 78 : 130) * (0.92 + Math.random() * 0.16);
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(34, now + 0.065);
    gain.gain.setValueAtTime(heavy ? 0.12 : 0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.07);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.075);
  }

  public playSeismicSlam(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(118, now);
    osc.frequency.exponentialRampToValueAtTime(28, now + 0.42);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(360, now);
    filter.frequency.exponentialRampToValueAtTime(80, now + 0.42);

    gain.gain.setValueAtTime(0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.46);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  public playCharmPulse(): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sine';
      const t = now + i * 0.055;
      osc.frequency.setValueAtTime(freq, t);
      osc.frequency.exponentialRampToValueAtTime(freq * 1.04, t + 0.35);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(t);
      osc.stop(t + 0.46);
    });
  }

  public playImpact(heavy = false): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = heavy ? 'square' : 'triangle';
    const base = heavy ? 150 : 210;
    osc.frequency.setValueAtTime(base * (0.9 + Math.random() * 0.2), now);
    osc.frequency.exponentialRampToValueAtTime(42, now + 0.14);
    gain.gain.setValueAtTime(heavy ? 0.2 : 0.09, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.16);
  }

  public playBloodMoonSiren(): void {
    if (!this.ctx || !this.alertGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 620;
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.linearRampToValueAtTime(215, now + 0.85);
    osc.frequency.linearRampToValueAtTime(132, now + 1.8);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.16, now + 0.25);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 1.9);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.alertGain);
    osc.start(now);
    osc.stop(now + 1.95);
  }

  public playGemPickup(comboBoost = 0): void {
    if (!this.ctx || !this.sfxGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    const base = 660 + Math.min(360, comboBoost * 18);
    osc.frequency.setValueAtTime(base, now);
    osc.frequency.exponentialRampToValueAtTime(base * 1.4, now + 0.08);
    gain.gain.setValueAtTime(0.05, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.095);
  }

  public playLevelUp(): void {
    if (!this.ctx || !this.alertGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const notes = [440, 554.37, 659.25, 880];
    notes.forEach((f, i) => {
      if (!this.ctx || !this.alertGain) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      const t = now + i * 0.07;
      osc.frequency.setValueAtTime(f, t);
      gain.gain.setValueAtTime(0.11, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.38);
      osc.connect(gain);
      gain.connect(this.alertGain);
      osc.start(t);
      osc.stop(t + 0.4);
    });
  }

  public playBossHorn(): void {
    if (!this.ctx || !this.alertGain || this.settings.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 280;
    osc.frequency.setValueAtTime(62, now);
    osc.frequency.linearRampToValueAtTime(55, now + 2.1);
    gain.gain.setValueAtTime(0.001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.3);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 2.2);
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.alertGain);
    osc.start(now);
    osc.stop(now + 2.25);
  }

  public dispose(): void {
    try {
      this.weatherSource?.stop();
      this.weatherSource?.disconnect();
      void this.ctx?.close();
    } catch {
      // Ignore cleanup errors on unstarted contexts
    }
    this.ctx = null;
    this.unlocked = false;
  }
}
