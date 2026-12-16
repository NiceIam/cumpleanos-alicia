/**
 * Todo el audio es sintetizado con Web Audio: cero archivos, cero derechos que gestionar.
 * La melodía de "Happy Birthday to You" es de dominio público.
 */
const NOTE: Record<string, number> = {
  F2: 87.31, G2: 98.0, C3: 130.81, F3: 174.61, G3: 196.0, E3: 164.81, A3: 220.0, B3: 246.94,
  G4: 392.0, A4: 440.0, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99,
};

// [nota, duración en tiempos] — compás de 3/4 con anacrusa
const MELODY: [string, number][] = [
  ['G4', 0.75], ['G4', 0.25], ['A4', 1], ['G4', 1], ['C5', 1], ['B4', 2],
  ['G4', 0.75], ['G4', 0.25], ['A4', 1], ['G4', 1], ['D5', 1], ['C5', 2],
  ['G4', 0.75], ['G4', 0.25], ['G5', 1], ['E5', 1], ['C5', 1], ['B4', 1], ['A4', 2],
  ['F5', 0.75], ['F5', 0.25], ['E5', 1], ['C5', 1], ['D5', 1], ['C5', 3],
];
// un acorde (raíz + quinta) por compás, después de la anacrusa
const BASS: [string, string][] = [
  ['C3', 'G3'], ['G2', 'B3'], ['G2', 'B3'], ['C3', 'G3'], ['C3', 'E3'], ['F2', 'A3'], ['G2', 'B3'], ['C3', 'G3'],
];

export class Sound {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private wet!: GainNode;
  private muted = false;

  get context() {
    return this.ctx;
  }

  /**
   * iOS suspende el AudioContext al bloquear la pantalla o cambiar de app, y no lo
   * reanuda solo. Cada toque y cada regreso a la pestaña intenta reanudarlo.
   */
  keepAlive() {
    const wake = () => {
      if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
    };
    document.addEventListener('click', wake);
    document.addEventListener('touchend', wake);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') wake();
    });
  }

  /** Debe llamarse dentro de un gesto del usuario (clic/toque), por política de autoplay. */
  init() {
    if (this.ctx) return;
    // iPhone con el switch de silencio: sin esto, Web Audio queda mudo
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if (nav.audioSession) nav.audioSession.type = 'playback';
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0.7;
    this.master.connect(ctx.destination);

    // reverb barata: impulso de ruido que decae, le da "habitación" a la cajita musical
    const conv = ctx.createConvolver();
    const len = ctx.sampleRate * 2.2;
    const ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    }
    conv.buffer = ir;
    this.wet = ctx.createGain();
    this.wet.gain.value = 0.28;
    this.wet.connect(conv).connect(this.master);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx) this.master.gain.setTargetAtTime(this.muted ? 0 : 0.7, this.ctx.currentTime, 0.05);
    return this.muted;
  }

  /** Nota de caja musical: fundamental + parciales agudos que decaen rápido. */
  private bell(freq: number, at: number, dur: number, gain = 0.18) {
    const ctx = this.ctx!;
    const out = ctx.createGain();
    out.gain.setValueAtTime(0, at);
    out.gain.linearRampToValueAtTime(gain, at + 0.006);
    out.gain.exponentialRampToValueAtTime(0.0001, at + Math.max(dur, 0.6) + 0.8);
    out.connect(this.master);
    out.connect(this.wet);
    for (const [mult, g, type] of [[1, 1, 'sine'], [2, 0.32, 'sine'], [3.01, 0.12, 'triangle']] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = freq * mult;
      const pg = ctx.createGain();
      pg.gain.value = g;
      o.connect(pg).connect(out);
      o.start(at);
      o.stop(at + Math.max(dur, 0.6) + 0.9);
    }
  }

  private pad(freq: number, at: number, dur: number, gain = 0.05) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(gain, at + 0.05);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o.connect(g);
    g.connect(this.master);
    g.connect(this.wet);
    o.start(at);
    o.stop(at + dur + 0.05);
  }

  /** Devuelve la duración total en segundos. */
  playBirthday(beat = 0.46): number {
    if (!this.ctx) return 0;
    const start = this.ctx.currentTime + 0.15;
    let t = start;
    for (const [n, beats] of MELODY) {
      this.bell(NOTE[n], t, beats * beat);
      t += beats * beat;
    }
    const barStart = start + beat; // tras la anacrusa
    BASS.forEach(([root, fifth], i) => {
      const at = barStart + i * 3 * beat;
      this.pad(NOTE[root], at, 3 * beat + 0.3, 0.07);
      this.pad(NOTE[fifth], at + beat, 2 * beat, 0.035);
    });
    return t - start + 1;
  }

  /** Tecla de terminal. */
  tick() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const at = ctx.currentTime;
    const buf = ctx.createBuffer(1, 600, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 4);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 2500;
    const g = ctx.createGain();
    g.gain.value = 0.12;
    src.connect(f).connect(g).connect(this.master);
    src.start(at);
  }

  /** Cuántas notas tiene la melodía de cumpleaños. */
  get melodyLength() {
    return MELODY.length;
  }

  /** Nota i de "Feliz cumpleaños", sola: el juego de teclas la va tocando acierto por acierto. */
  melodyNote(i: number) {
    if (!this.ctx) return;
    const [name] = MELODY[((i % MELODY.length) + MELODY.length) % MELODY.length];
    this.bell(NOTE[name], this.ctx.currentTime + 0.01, 0.7, 0.2);
  }

  /** Nota afinada de caja musical (escala pentatónica): para el juego de memoria. */
  tone(i: number) {
    if (!this.ctx) return;
    const scale = [523.25, 659.25, 783.99, 1046.5, 1174.66, 1318.51];
    this.bell(scale[((i % scale.length) + scale.length) % scale.length], this.ctx.currentTime + 0.01, 0.5, 0.16);
  }

  /** Arpegio brillante para momentos mágicos. */
  chime() {
    if (!this.ctx) return;
    const at = this.ctx.currentTime;
    [1046.5, 1318.5, 1568, 2093].forEach((f, i) => this.bell(f, at + i * 0.07, 0.4, 0.07));
  }

  /** "Pop" de confeti. */
  pop() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const at = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(700, at);
    o.frequency.exponentialRampToValueAtTime(120, at + 0.12);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.25, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.16);
    o.connect(g).connect(this.master);
    o.start(at);
    o.stop(at + 0.2);
  }

  /** Barrido para transiciones. */
  whoosh() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const at = ctx.currentTime;
    const len = ctx.sampleRate * 0.9;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.2;
    f.frequency.setValueAtTime(300, at);
    f.frequency.exponentialRampToValueAtTime(3000, at + 0.5);
    f.frequency.exponentialRampToValueAtTime(600, at + 0.9);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(0.18, at + 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.9);
    src.connect(f).connect(g).connect(this.master);
    src.start(at);
  }
}
