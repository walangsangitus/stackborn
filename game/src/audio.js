// All sound is synthesised here: no files, no network, one AudioContext started on the first click.

const MASTER_GAIN = 0.7;
const MUTE_RAMP = 0.015; // seconds: a short ramp keeps muting from clicking

export class Audio {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.muted = false;
    this.drone = null;
  }

  resume() {
    if (!this.ctx) {
      const Ctor = window.AudioContext || window.webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_GAIN;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) {
      const now = this.ctx.currentTime;
      const target = this.muted ? 0 : MASTER_GAIN;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setTargetAtTime(target, now, MUTE_RAMP);
    }
    return this.muted;
  }

  tone(freq, dur, type, gain, slideTo, delay) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
    env.gain.setValueAtTime(0.0001, t0);
    env.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain ?? 0.16), t0 + Math.min(0.02, dur * 0.25));
    env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(env).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.03);
  }

  noise(dur, gain, cutoff, delay) {
    if (!this.ctx) return;
    const t0 = this.ctx.currentTime + (delay || 0);
    const len = Math.max(1, Math.floor(this.ctx.sampleRate * dur));
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const k = 1 - i / len;
      data[i] = (Math.random() * 2 - 1) * k * k;
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = cutoff || 900;
    const env = this.ctx.createGain();
    env.gain.value = gain ?? 0.2;
    src.connect(filter).connect(env).connect(this.master);
    src.start(t0);
  }

  dig(kind, stack) {
    const lift = Math.min(stack || 0, 24);
    this.noise(0.16, 0.2, (kind === 'flint' ? 1500 : 750) + lift * 45);
    this.tone((kind === 'flint' ? 190 : 140) + lift * 14, 0.09, 'triangle', 0.1, 80 + lift * 10);
    // The absorb chime climbs a whole step per block carried.
    this.tone(520 + lift * 24, 0.12, 'sine', 0.05, 700 + lift * 26);
  }

  plant() {
    this.tone(320, 0.10, 'sine', 0.14, 480);
    this.tone(480, 0.14, 'sine', 0.08, 620, 0.04);
  }

  place() {
    this.noise(0.09, 0.14, 1200);
    this.tone(240, 0.07, 'triangle', 0.09, 300);
  }

  whoosh() {
    this.noise(0.34, 0.15, 1900);
    this.tone(180, 0.3, 'sine', 0.05, 430);
  }

  deny() {
    this.tone(140, 0.16, 'square', 0.06, 96);
  }

  crumble() {
    this.noise(0.32, 0.22, 700);
    this.tone(120, 0.3, 'triangle', 0.12, 70);
    this.tone(80, 0.36, 'sine', 0.1, 48, 0.04);
  }

  heart() {
    this.tone(58, 0.16, 'sine', 0.17, 40);
    this.tone(50, 0.2, 'sine', 0.1, 34, 0.17);
  }

  thud() {
    this.noise(0.2, 0.2, 420);
    this.tone(90, 0.18, 'sine', 0.16, 52);
  }

  heavyThud(count) {
    this.noise(0.34, 0.3, 300);
    this.tone(62, 0.32, 'sine', 0.22, 36);
    this.tone(44, 0.42, 'sine', 0.14, 28, 0.05);
    this.noise(0.1, 0.1 + Math.min(count || 1, 8) * 0.012, 1400, 0.06);
  }

  crystal() {
    const notes = [1046, 1318, 1568, 2093];
    notes.forEach((n, i) => this.tone(n, 0.55, 'sine', 0.07, n * 1.002, i * 0.06));
    this.noise(0.45, 0.06, 5200);
  }

  grow() {
    this.tone(560, 0.07, 'sine', 0.05, 720);
  }

  harvest() {
    this.tone(880, 0.10, 'triangle', 0.10, 1180);
    this.tone(1320, 0.16, 'sine', 0.07, 1560, 0.05);
  }

  wake() {
    const notes = [392, 494, 587, 784];
    notes.forEach((n, i) => this.tone(n, 0.9, 'sine', 0.11, n * 1.005, i * 0.11));
  }

  win() {
    const notes = [523, 659, 784, 1046, 1318];
    notes.forEach((n, i) => this.tone(n, 0.8, 'triangle', 0.12, n, i * 0.1));
  }

  fall() {
    this.tone(420, 1.1, 'sine', 0.16, 40);
    this.noise(0.9, 0.14, 500);
  }

  ui() {
    this.tone(620, 0.06, 'square', 0.04, 760);
  }

  ambience() {
    if (!this.ctx || this.drone) return;
    const gain = this.ctx.createGain();
    gain.gain.value = 0.0001;
    gain.gain.exponentialRampToValueAtTime(0.035, this.ctx.currentTime + 3);
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 520;
    const oscs = [110, 164.81, 220].map((f, i) => {
      const o = this.ctx.createOscillator();
      o.type = i === 2 ? 'triangle' : 'sine';
      o.frequency.value = f;
      o.detune.value = i === 1 ? 6 : -4;
      o.connect(gain);
      o.start();
      return o;
    });
    gain.connect(filter).connect(this.master);
    this.drone = { gain, oscs };
  }
}
