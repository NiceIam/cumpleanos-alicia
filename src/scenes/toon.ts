import * as THREE from 'three';

/** Paleta compartida con las ilustraciones: crema, amarillo, rosa, celeste y tinta café. */
export const PALETTE = {
  cream: '#fff4d6',
  sponge: '#fbe3b0',
  vanilla: '#fff8ec',
  butter: '#ffe08a',
  pink: '#f7b5c6',
  rose: '#ef8fa8',
  sky: '#a9cdee',
  mint: '#bfe8cf',
  lilac: '#d6c4f2',
  ink: '#5b3a29',
};

const gradientMap = (() => {
  // 3 escalones de luz: el sombreado "cel" típico de animación
  const tex = new THREE.DataTexture(new Uint8Array([110, 190, 255]), 3, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.needsUpdate = true;
  return tex;
})();

export function toon(color: string, extra: Partial<THREE.MeshToonMaterialParameters> = {}) {
  return new THREE.MeshToonMaterial({ color, gradientMap, ...extra });
}

const outlineCache = new Map<number, THREE.ShaderMaterial>();

/**
 * Contorno por "casco invertido": se dibuja la misma geometría inflada por sus normales,
 * solo las caras traseras, en color tinta. Funciona bien con geometrías de normales suaves.
 */
function outlineMaterial(thickness: number) {
  const key = Math.round(thickness * 1000);
  let mat = outlineCache.get(key);
  if (!mat) {
    mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(PALETTE.ink) }, uThickness: { value: thickness } },
      vertexShader: /* glsl */ `
        uniform float uThickness;
        void main() {
          vec3 p = position + normalize(normal) * uThickness;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        void main() {
          gl_FragColor = vec4(uColor, 1.0);
          #include <colorspace_fragment>
        }
      `,
      side: THREE.BackSide,
    });
    outlineCache.set(key, mat);
  }
  return mat;
}

export function withOutline<T extends THREE.Mesh>(mesh: T, thickness = 0.022): T {
  const outline = new THREE.Mesh(mesh.geometry, outlineMaterial(thickness));
  outline.name = 'outline';
  outline.raycast = () => {}; // el contorno no debe interceptar clics
  mesh.add(outline);
  return mesh;
}

/**
 * Cilindro con bordes redondeados (torno). Las normales quedan suaves,
 * así el contorno no se rompe en las esquinas y el pastel se ve "acolchado".
 */
export function roundedCylinder(radius: number, height: number, bevel = 0.08, segments = 48) {
  const pts: THREE.Vector2[] = [new THREE.Vector2(0, 0)];
  const arc = (cx: number, cy: number, from: number, to: number) => {
    for (let i = 0; i <= 6; i++) {
      const a = from + ((to - from) * i) / 6;
      pts.push(new THREE.Vector2(cx + Math.cos(a) * bevel, cy + Math.sin(a) * bevel));
    }
  };
  arc(radius - bevel, bevel, -Math.PI / 2, 0);
  arc(radius - bevel, height - bevel, 0, Math.PI / 2);
  pts.push(new THREE.Vector2(0, height));
  // LatheGeometry ya calcula normales suaves y continuas en la costura: no recalcular
  return new THREE.LatheGeometry(pts, segments);
}

/** Estrella de 4 puntas, como los destellos de las ilustraciones. */
export function sparkleGeometry(size = 0.12) {
  const s = new THREE.Shape();
  const inner = size * 0.28;
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 2;
    const r = i % 2 === 0 ? size : inner;
    const x = Math.cos(a) * r;
    const y = Math.sin(a) * r;
    if (i === 0) s.moveTo(x, y);
    else s.lineTo(x, y);
  }
  s.closePath();
  return new THREE.ShapeGeometry(s);
}

export function heartGeometry(size = 0.12) {
  const s = new THREE.Shape();
  const k = size;
  s.moveTo(0, -k);
  s.bezierCurveTo(k * 1.2, -k * 0.2, k * 1.1, k * 0.9, 0, k * 0.45);
  s.bezierCurveTo(-k * 1.1, k * 0.9, -k * 1.2, -k * 0.2, 0, -k);
  return new THREE.ShapeGeometry(s, 12);
}
