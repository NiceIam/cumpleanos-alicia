/**
 * Detecta un soplido en el micrófono.
 *
 * Un soplido es ruido de banda ancha con mucha energía en graves (el viento golpeando
 * la cápsula). Medimos el RMS de la señal y lo comparamos contra el ruido ambiente
 * calibrado al inicio. Es heurístico: hablar fuerte también cuenta, y está bien,
 * porque el botón "mantén presionado" existe como alternativa.
 *
 * IMPORTANTE: desactivamos noiseSuppression, porque los navegadores filtran
 * justamente el soplido como si fuera ruido.
 */
export class BlowDetector {
  private analyser: AnalyserNode | null = null;
  private stream: MediaStream | null = null;
  private data = new Float32Array(1024);
  private threshold = 0.05;
  private smooth = 0;
  /** Se incrementa en cada stop(): un start() que termina tarde sabe que ya no lo quieren. */
  private generation = 0;

  /** Devuelve false si se llamó stop() mientras se esperaba el permiso. */
  async start(ctx: AudioContext): Promise<boolean> {
    const gen = this.generation;
    const stream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    if (gen !== this.generation) {
      // las velas se apagaron (con el botón) mientras el usuario aceptaba el permiso
      stream.getTracks().forEach((t) => t.stop());
      return false;
    }
    this.stream = stream;
    if (ctx.state !== 'running') await ctx.resume();
    const src = ctx.createMediaStreamSource(stream);
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.data = new Float32Array(this.analyser.fftSize);
    src.connect(this.analyser); // no se conecta a la salida: no queremos oírnos

    // calibrar ~0.5 s de ruido ambiente
    let floor = 0;
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 50));
      floor = Math.max(floor, this.rms());
    }
    this.threshold = Math.max(0.035, floor * 3);
    return gen === this.generation;
  }

  private rms() {
    if (!this.analyser) return 0;
    this.analyser.getFloatTimeDomainData(this.data);
    let sum = 0;
    for (let i = 0; i < this.data.length; i++) sum += this.data[i] * this.data[i];
    return Math.sqrt(sum / this.data.length);
  }

  /** Fuerza del soplido 0..1, suavizada. */
  read(): number {
    const raw = Math.min(1, Math.max(0, (this.rms() - this.threshold) / (this.threshold * 2.5)));
    this.smooth += (raw - this.smooth) * (raw > this.smooth ? 0.5 : 0.12);
    return this.smooth;
  }

  stop() {
    this.generation++;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.analyser = null;
  }
}
