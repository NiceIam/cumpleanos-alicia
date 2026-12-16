import * as THREE from 'three';
import gsap from 'gsap';

const COLORS = ['#f7b5c6', '#ffe08a', '#a9cdee', '#bfe8cf', '#d6c4f2', '#ef8fa8'];
const INK = '#5b3a29';

interface Letter {
  ch: string;
  color: string;
  line: number;
  /** posición de reposo, en px CSS dentro del canvas */
  x: number;
  y: number;
  /** propiedades animadas por GSAP */
  dy: number;
  scale: number;
  rot: number;
  alpha: number;
  phase: number;
}

/**
 * Título tipo sticker dibujado en un canvas 2D que se compone DENTRO del shader ASCII.
 *
 * ¿Por qué no HTML? Porque el HTML flota encima del WebGL y el shader nunca lo toca:
 * el título se quedaba "normal" cuando todo lo demás pasaba a ASCII. Aquí es una capa
 * más de la escena: la lluvia, la onda de revelado y el lente del dedo lo afectan igual.
 *
 * Solo se sube a la GPU la franja superior donde vive el título (no la pantalla entera).
 */
export class CanvasTitle {
  readonly canvas = document.createElement('canvas');
  /** Se recrea al cambiar de tamaño (ver `layout`): no es readonly a propósito. */
  texture: THREE.CanvasTexture;
  private readonly ctx: CanvasRenderingContext2D;
  private letters: Letter[] = [];
  private lines: string[] = [];
  private dpr = 1;
  private width = 1;
  private height = 1;
  private fontPx = 40;
  private top = 14;
  active = false;

  constructor() {
    this.ctx = this.canvas.getContext('2d')!;
    this.texture = this.makeTexture();
    window.addEventListener('resize', () => this.lines.length && this.layout());
  }

  private makeTexture() {
    const tex = new THREE.CanvasTexture(this.canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.minFilter = THREE.LinearFilter;
    tex.generateMipmaps = false;
    return tex;
  }

  /** Franja que ocupa el título en pantalla, en uv (x, y, w, h; y hacia arriba). */
  get box(): [number, number, number, number] {
    const vh = window.innerHeight;
    return [0, 1 - this.height / vh, 1, this.height / vh];
  }

  set(lines: string[]) {
    this.lines = lines;
    this.layout();
    this.active = true;
  }

  hide() {
    this.active = false;
  }

  /** Entrada letra por letra con rebote (la misma coreografía que tenía el título HTML). */
  pop() {
    for (const l of this.letters) {
      l.dy = 90;
      l.scale = 0;
      l.rot = gsap.utils.random(-0.7, 0.7);
      l.alpha = 0;
    }
    gsap.to(this.letters, { dy: 0, scale: 1, rot: 0, alpha: 1, duration: 0.9, ease: 'back.out(2.2)', stagger: 0.045 });
  }

  /** Mismo tamaño y posición que el CSS anterior (.title y su versión de celular). */
  private layout() {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const narrow = vw <= 600;
    this.fontPx = narrow ? Math.min(40, Math.max(24, vw * 0.082)) : Math.min(84, Math.max(26, Math.min(vw * 0.066, vh * 0.07)));
    const safeTop = 14;
    this.top = safeTop + (narrow ? 46 : 0);
    const lineH = this.fontPx * 1.02;
    const big = 1.35;
    this.height = Math.ceil(this.top + lineH + lineH * big + this.fontPx * 0.5);
    this.width = vw;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const cw = Math.ceil(this.width * this.dpr);
    const ch = Math.ceil(this.height * this.dpr);
    if (cw !== this.canvas.width || ch !== this.canvas.height) {
      this.canvas.width = cw;
      this.canvas.height = ch;
      // three.js reserva la memoria de la textura con su tamaño inicial (texStorage2D):
      // si el canvas cambia de tamaño hay que crear OTRA textura, o queda corrupta
      this.texture.dispose();
      this.texture = this.makeTexture();
    }

    const ctx = this.ctx;
    const prev = this.letters;
    this.letters = [];
    let n = 0;
    this.lines.forEach((line, li) => {
      const size = this.fontPx * (li === 1 ? big : 1);
      ctx.font = `700 ${size}px Fredoka, ui-rounded, system-ui, sans-serif`;
      const total = ctx.measureText(line).width;
      let x = (vw - total) / 2;
      const y = this.top + (li === 0 ? lineH * 0.5 : lineH + (lineH * big) / 2);
      for (const ch of line) {
        const w = ctx.measureText(ch).width;
        const old = prev[n];
        this.letters.push({
          ch,
          color: COLORS[n % COLORS.length],
          line: li,
          x: x + w / 2,
          y,
          dy: old?.dy ?? 0,
          scale: old?.scale ?? 1,
          rot: old?.rot ?? 0,
          alpha: old?.alpha ?? 1,
          phase: (n * 0.09) % 1.6,
        });
        x += w;
        n++;
      }
    });
  }

  /** Redibuja (con el bamboleo continuo). Devuelve false si no hay nada que mostrar. */
  draw(t: number): boolean {
    if (!this.active) return false;
    const ctx = this.ctx;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.width, this.height);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    for (const l of this.letters) {
      if (l.alpha <= 0.01 || l.ch === ' ') continue;
      const size = this.fontPx * (l.line === 1 ? 1.35 : 1);
      const bob = Math.sin(((t + l.phase) / 1.6) * Math.PI * 2) * size * 0.04;
      ctx.save();
      ctx.globalAlpha = Math.min(1, l.alpha);
      ctx.translate(l.x, l.y + l.dy + bob);
      ctx.rotate(l.rot);
      ctx.scale(l.scale, l.scale);
      ctx.font = `700 ${size}px Fredoka, ui-rounded, system-ui, sans-serif`;
      // sombra sólida + contorno café + relleno de color: el look "sticker"
      ctx.fillStyle = INK;
      ctx.fillText(l.ch, 0, size * 0.07);
      ctx.strokeStyle = INK;
      ctx.lineWidth = size * 0.18;
      ctx.strokeText(l.ch, 0, 0);
      ctx.fillStyle = l.color;
      ctx.fillText(l.ch, 0, 0);
      ctx.restore();
    }
    this.texture.needsUpdate = true;
    return true;
  }
}
