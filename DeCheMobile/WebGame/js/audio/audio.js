/**
 * Authentic AoE1 Web Audio API Engine
 * Loads & decodes extracted WAVs from sounds.drs with per-sound cooldowns
 * and voice limiting for crisp distortion-free mobile playback.
 */
export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.manifest = {};
    this.buffers = new Map();
    this.loading = new Set();
    this.lastPlayed = new Map();
    this.activeVoices = 0;
  }

  init(manifest) {
    this.manifest = manifest || {};
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) this.ctx = new AC();
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    // Preload core frequent sounds once audio context is unlocked
    const core = ['click', 'vill_sel', 'vill_ack', 'mil_sel', 'chop', 'arrow', 'sword', 'build', 'birth', 'ready', 'wololo', 'horn', 'boom', 'age_up'];
    for (const k of core) this._ensureLoaded(k);
  }

  async _ensureLoaded(name) {
    if (this.buffers.has(name) || this.loading.has(name) || !this.manifest[name] || !this.ctx) return;
    this.loading.add(name);
    try {
      const res = await fetch(this.manifest[name]);
      const arr = await res.arrayBuffer();
      const buf = await this.ctx.decodeAudioData(arr);
      this.buffers.set(name, buf);
    } catch (_) {
      // Ignore individual decode failure
    } finally {
      this.loading.delete(name);
    }
  }

  play(name, volume = 0.65, minGapMs = 80) {
    if (this.muted || !this.ctx || !this.manifest[name]) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    const now = performance.now();
    const prev = this.lastPlayed.get(name) || 0;
    if (now - prev < minGapMs) return;
    if (this.activeVoices >= 12) return;

    const buf = this.buffers.get(name);
    if (!buf) {
      this._ensureLoaded(name);
      return;
    }
    this.lastPlayed.set(name, now);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    const gain = this.ctx.createGain();
    gain.gain.value = volume;
    src.connect(gain);
    gain.connect(this.ctx.destination);
    this.activeVoices++;
    src.onended = () => { this.activeVoices = Math.max(0, this.activeVoices - 1); };
    src.start(0);
  }
}

export function haptic(type) {
  try {
    if (window.webkit?.messageHandlers?.haptic) {
      window.webkit.messageHandlers.haptic.postMessage(type);
    }
  } catch (_) {}
}
