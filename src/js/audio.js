/**
 * Motor de audio sintetizado con Web Audio API (sin archivos MP3 externos).
 * Produce pulsos suaves y armónicos para cuenta regresiva, inicio, descanso y cierre.
 */

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.volume = 0.22;
  }

  configure({ enabled = true, volume = 0.22 } = {}) {
    this.enabled = Boolean(enabled);
    this.volume = Math.min(0.6, Math.max(0.05, Number(volume) || 0.22));
  }

  ensureContext() {
    if (!this.enabled) return null;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  tone(freq, duration = 0.14, delay = 0, type = 'sine', gainScale = 1) {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    const peak = this.volume * gainScale;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(peak, now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  tick() {
    this.tone(660, 0.08, 0, 'sine', 0.6);
  }

  start() {
    this.tone(523.25, 0.14, 0, 'triangle', 0.8);
    this.tone(783.99, 0.22, 0.11, 'sine', 0.9);
  }

  rest() {
    this.tone(587.33, 0.16, 0, 'sine', 0.7);
    this.tone(440.0, 0.26, 0.12, 'sine', 0.65);
  }

  complete() {
    this.tone(523.25, 0.18, 0, 'sine', 0.8);
    this.tone(659.25, 0.2, 0.11, 'sine', 0.85);
    this.tone(783.99, 0.26, 0.22, 'sine', 0.9);
    this.tone(1046.5, 0.42, 0.34, 'triangle', 0.75);
  }
}

export const soundEngine = new SoundEngine();
