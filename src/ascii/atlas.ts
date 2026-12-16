import * as THREE from 'three';

/** Rampa de densidad: de "vacío" a "lleno". El índice sale de la luminancia de cada celda. */
export const RAMP = ' .,:;-=+*ox%#@';
/** Glifos de trazo, en orden: horizontal, diagonal ↗, vertical, diagonal ↘. */
const STROKES = '-/|\\';
/** Glifos extra que solo aparecen mientras la celda "parpadea" en la lluvia. */
const EXTRA = '♥✦★✿01';

export interface GlyphAtlas {
  texture: THREE.CanvasTexture;
  rampCount: number;
  strokeStart: number;
  total: number;
  cellPx: number;
  style: GlyphStyle;
}

/**
 * Dibuja todos los glifos en una tira horizontal, al tamaño EXACTO de la celda en pantalla.
 * Con muestreo NEAREST cada píxel del glifo cae en un píxel de pantalla: letras nítidas,
 * sin el borroso de reducir un atlas grande con filtrado lineal.
 */
export interface GlyphStyle {
  /** alto del glifo respecto a la celda: < 1 deja aire entre letras (se lee como ASCII, no como bloques) */
  scale: number;
  weight: 400 | 700;
}

export function createGlyphAtlas(cellPx: number, style: GlyphStyle = { scale: 0.95, weight: 700 }): GlyphAtlas {
  const chars = [...RAMP, ...STROKES, ...EXTRA];
  const size = Math.max(4, Math.round(cellPx));
  const canvas = document.createElement('canvas');
  canvas.width = size * chars.length;
  canvas.height = size;

  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = '#fff';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = `${style.weight} ${Math.round(size * style.scale)}px "JetBrains Mono", ui-monospace, Consolas, monospace`;
  chars.forEach((c, i) => {
    // los trazos se dibujan como líneas, no como texto: así conectan de celda a celda
    const s = STROKES.indexOf(c);
    if (s >= 0) {
      drawStroke(ctx, i * size, size, s, style.weight === 400 ? 0.12 : 0.2);
      return;
    }
    ctx.fillText(c, i * size + size / 2, size / 2 + size * 0.05);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.NoColorSpace; // es una máscara, no un color
  texture.minFilter = THREE.NearestFilter;
  texture.magFilter = THREE.NearestFilter;
  texture.generateMipmaps = false;

  return {
    texture,
    rampCount: RAMP.length,
    strokeStart: RAMP.length,
    total: chars.length,
    cellPx: size,
    style,
  };
}

/** Línea de borde a borde de la celda, para que los contornos se lean continuos. */
function drawStroke(ctx: CanvasRenderingContext2D, x0: number, size: number, kind: number, width: number) {
  const w = Math.max(1.2, size * width);
  ctx.save();
  // recortar a la celda: el remate cuadrado no debe invadir el glifo vecino del atlas
  ctx.beginPath();
  ctx.rect(x0, 0, size, size);
  ctx.clip();
  ctx.strokeStyle = '#fff';
  ctx.lineWidth = w;
  ctx.lineCap = 'square';
  ctx.beginPath();
  const m = size / 2;
  const e = size; // los extremos tocan el borde de la celda
  if (kind === 0) {
    ctx.moveTo(x0, m);
    ctx.lineTo(x0 + e, m);
  } else if (kind === 1) {
    ctx.moveTo(x0, e);
    ctx.lineTo(x0 + e, 0);
  } else if (kind === 2) {
    ctx.moveTo(x0 + m, 0);
    ctx.lineTo(x0 + m, e);
  } else {
    ctx.moveTo(x0, 0);
    ctx.lineTo(x0 + e, e);
  }
  ctx.stroke();
  ctx.restore();
}
