// Moteurs et graviers synthétisés avec WebAudio ; une voix par joueur.
export class Sound {
  constructor() { this.muted = false; this.voices = []; }

  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const c = (this.ctx = new Ctx());
    this.master = c.createGain(); this.master.gain.value = 0; this.master.connect(c.destination);
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.voices = [0, 1].map(() => this.voice());
  }

  voice() {
    const c = this.ctx, out = c.createGain(), pan = c.createStereoPanner();
    out.gain.value = 0; out.connect(pan).connect(this.master);
    const filter = c.createBiquadFilter(), engine = c.createGain();
    filter.type = 'lowpass'; filter.Q.value = 2; engine.gain.value = 0;
    filter.connect(engine).connect(out);
    const osc = [['sawtooth', 1, 0.5], ['square', 0.5, 0.4], ['sawtooth', 1.51, 0.18]].map(([type, ratio, vol]) => {
      const o = c.createOscillator(), g = c.createGain();
      o.type = type; g.gain.value = vol; o.connect(g).connect(filter); o.start();
      return { o, ratio };
    });
    const n = c.createBufferSource(), band = c.createBiquadFilter(), gravel = c.createGain();
    n.buffer = this.noise; n.loop = true; band.type = 'bandpass'; band.Q.value = 0.6; gravel.gain.value = 0;
    n.connect(band).connect(gravel).connect(out); n.start();
    const h = c.createBiquadFilter(), hiss = c.createGain();
    h.type = 'highpass'; h.frequency.value = 3200; hiss.gain.value = 0; n.connect(h).connect(hiss).connect(out);
    return { hiss, out, pan, filter, engine, osc, band, gravel };
  }

  update(cars, active) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, set = (p, v, k = 0.05) => p.setTargetAtTime(v, t, k);
    set(this.master.gain, active && !this.muted ? 0.5 : 0, 0.08);
    this.voices.forEach((v, i) => {
      const car = cars[i], duo = cars.length > 1;
      set(v.out.gain, car ? (duo ? 0.65 : 1) : 0);
      if (!car) return;
      const gas = car.throttle || 0, f = (45 + car.rpm * 135) * (i ? 1.12 : 1) * (car.boosting ? 1.12 : 1);
      // Sifflement de la NOS.
      set(v.hiss.gain, car.boosting ? 0.32 : 0, 0.06);
      set(v.pan.pan, duo ? (i ? 0.5 : -0.5) : 0);
      for (const { o, ratio } of v.osc) set(o.frequency, f * ratio);
      set(v.filter.frequency, 350 + car.rpm * 1500 + gas * 900);
      set(v.engine.gain, 0.12 + gas * 0.12);
      set(v.band.frequency, 500 + car.speed * 28);
      set(v.gravel.gain, Math.min(0.5, car.speed * 0.004 + car.slip * Math.min(1, car.speed / 12) * 0.7));
    });
  }

  thump(power = 1) {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, n = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
    n.buffer = this.noise; f.type = 'lowpass'; f.frequency.value = 420;
    g.gain.setValueAtTime(0.9 * power, c.currentTime); g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + 0.25);
    n.connect(f).connect(g).connect(this.master); n.start(); n.stop(c.currentTime + 0.3);
  }

  // Choc : coup sourd, tôle froissée et bris de verre selon la violence.
  crash(power = 1, glass = false) {
    this.thump(power);
    if (!this.ctx || this.muted) return;
    const c = this.ctx, burst = (type, f, q, vol, dur, delay = 0) => {
      const n = c.createBufferSource(), b = c.createBiquadFilter(), g = c.createGain(), t = c.currentTime + delay;
      n.buffer = this.noise; n.playbackRate.value = 0.7 + Math.random() * 0.6; b.type = type; b.frequency.value = f; b.Q.value = q;
      g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      n.connect(b).connect(g).connect(this.master); n.start(t, Math.random()); n.stop(t + dur);
    };
    burst('bandpass', 900, 1.2, 0.8 * power, 0.35); burst('bandpass', 2300, 4, 0.5 * power, 0.22, 0.03);
    if (glass) for (let i = 0; i < 5; i++) burst('bandpass', 4200 + Math.random() * 4000, 14, 0.5 * power, 0.12, 0.05 + Math.random() * 0.3);
  }

  beep(freq, dur = 0.15) {
    if (!this.ctx || this.muted) return;
    const c = this.ctx, o = c.createOscillator(), g = c.createGain();
    o.frequency.value = freq; g.gain.setValueAtTime(0.25, c.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    o.connect(g).connect(c.destination); o.start(); o.stop(c.currentTime + dur);
  }

  dispose() { this.ctx?.close(); this.ctx = null; this.voices = []; }
}
