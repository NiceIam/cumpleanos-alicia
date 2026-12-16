import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import fontData from 'three/examples/fonts/helvetiker_bold.typeface.json';
import gsap from 'gsap';
import { PALETTE, toon, withOutline } from '../scenes/toon';

/**
 * Piezas compartidas por los microjuegos: así cada nivel es corto y todos se ven
 * del mismo mundo (toon + contorno café, la paleta pastel del pastel).
 */

export const COLORS = [PALETTE.pink, PALETTE.sky, PALETTE.butter, PALETTE.lilac, PALETTE.mint, PALETTE.rose];
export const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)];
export const rand = (a: number, b: number) => a + Math.random() * (b - a);

/**
 * Corre un objeto (en z = 0) lo justo para que quepa completo en el área visible, midiendo
 * su caja real: no todos los muñequitos tienen el mismo tamaño ni el mismo origen.
 */
export function keepInView(obj: THREE.Object3D, halfW: number, halfH: number, margin = 0.3) {
  obj.updateMatrixWorld(true);
  const b = new THREE.Box3().setFromObject(obj);
  if (b.isEmpty()) return;
  if (b.max.x > halfW - margin) obj.position.x -= b.max.x - (halfW - margin);
  if (b.min.x < -halfW + margin) obj.position.x += -halfW + margin - b.min.x;
  if (b.min.y < -halfH + margin) obj.position.y += -halfH + margin - b.min.y;
  if (b.max.y > halfH - margin) obj.position.y -= b.max.y - (halfH - margin);
}

/**
 * Tecla → opción n-ésima de izquierda a derecha (o -1).
 * Números 1..n, o flechas: con 4 opciones ← ↓ ↑ →, con 3 ← (↓ o ↑) →, con 2 ← →.
 */
export function choiceKey(code: string, n: number): number {
  const d = /^(?:Digit|Numpad)(\d)$/.exec(code);
  if (d) {
    const i = Number(d[1]) - 1;
    return i >= 0 && i < n ? i : -1;
  }
  if (n === 4) return ['ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowRight'].indexOf(code);
  if (n === 3) return { ArrowLeft: 0, ArrowDown: 1, ArrowUp: 1, ArrowRight: 2 }[code] ?? -1;
  return ['ArrowLeft', 'ArrowRight'].indexOf(code);
}

const font = new FontLoader().parse(fontData as never);

/** Aplastón + rebote: el gesto de "¡bien!". */
export function squash(obj: THREE.Object3D, s = obj.scale.x) {
  gsap.timeline()
    .to(obj.scale, { x: s * 1.2, y: s * 0.8, z: s * 1.2, duration: 0.08, overwrite: true })
    .to(obj.scale, { x: s, y: s, z: s, duration: 0.4, ease: 'elastic.out(1.2, 0.4)' });
}

/** Saltito vertical sobre su posición actual. */
export function hop(obj: THREE.Object3D, height = 0.6) {
  const y0 = obj.position.y;
  gsap.timeline()
    .to(obj.position, { y: y0 + height, duration: 0.18, ease: 'power2.out' })
    .to(obj.position, { y: y0, duration: 0.2, ease: 'power2.in' });
}

/** Sacudida de "¡no!" (error). */
export function shake(obj: THREE.Object3D) {
  const x0 = obj.position.x;
  gsap.timeline()
    .to(obj.position, { x: x0 - 0.12, duration: 0.05 })
    .to(obj.position, { x: x0 + 0.12, duration: 0.05, repeat: 3, yoyo: true })
    .to(obj.position, { x: x0, duration: 0.05 });
}

export function text3D(str: string, size = 0.3, color = '#ffffff') {
  const geo = new TextGeometry(str, { font, size, depth: size * 0.25, curveSegments: 6, bevelEnabled: true, bevelThickness: size * 0.05, bevelSize: size * 0.04, bevelSegments: 2 });
  geo.center();
  return withOutline(new THREE.Mesh(geo, toon(color)), size * 0.05);
}

/** Botón 3D tipo tecla de juguete con texto (para respuestas: "5", "7"...). */
export function button3D(label: string, color: string, w = 1.1, h = 0.8) {
  const g = new THREE.Group();
  const base = withOutline(new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.18, 3, 0.12), toon(PALETTE.ink)), 0.01);
  base.position.set(0, -0.06, -0.08);
  g.add(base);
  const cap = withOutline(new THREE.Mesh(new RoundedBoxGeometry(w, h, 0.22, 3, 0.12), toon(color)), 0.012);
  g.add(cap);
  const t = text3D(label, h * 0.42);
  t.position.z = 0.14;
  g.add(t);
  return g;
}

export function gift(color = PALETTE.sky, ribbon = PALETTE.pink, size = 1): THREE.Group {
  const g = new THREE.Group();
  const s = size;
  const body = withOutline(new THREE.Mesh(new RoundedBoxGeometry(0.9 * s, 0.75 * s, 0.9 * s, 3, 0.06 * s), toon(color)), 0.018);
  body.position.y = 0.375 * s;
  g.add(body);
  const rib = toon(ribbon);
  for (const [w, d] of [[0.94, 0.18], [0.18, 0.94]]) {
    const band = new THREE.Mesh(new RoundedBoxGeometry(w * s, 0.77 * s, d * s, 2, 0.03 * s), rib);
    band.position.y = 0.375 * s;
    g.add(band);
  }
  for (const side of [-1, 1]) {
    const loop = withOutline(new THREE.Mesh(new THREE.TorusGeometry(0.14 * s, 0.05 * s, 10, 20), rib), 0.012);
    loop.position.set(side * 0.13 * s, 0.86 * s, 0);
    loop.rotation.z = side * 0.6;
    loop.scale.y = 0.7;
    g.add(loop);
  }
  return g;
}

export function balloon(color: string): THREE.Group {
  const g = new THREE.Group();
  const ball = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.45, 24, 18), toon(color)), 0.022);
  ball.scale.set(1, 1.18, 1);
  g.add(ball);
  const knot = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.07, 0.11, 10), toon(color)), 0.012);
  knot.position.y = -0.58;
  g.add(knot);
  const shine = new THREE.Mesh(new THREE.CircleGeometry(0.08, 12), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  shine.position.set(-0.17, 0.22, 0.42);
  shine.scale.set(0.7, 1.2, 1);
  g.add(shine);
  const string = new THREE.Line(
    new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, -0.62, 0), new THREE.Vector3(0.08, -1.0, 0), new THREE.Vector3(-0.04, -1.4, 0)]),
    new THREE.LineBasicMaterial({ color: PALETTE.ink }),
  );
  g.add(string);
  return g;
}

/** Porción de pastel. Sin contorno en la cuña: en las caras planas del corte el casco se ve como una mancha negra. */
export function cakeSlice(): THREE.Group {
  const g = new THREE.Group();
  const angle = Math.PI / 2.6;
  g.add(new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.45, 0.3, 20, 1, false, 0, angle), toon(PALETTE.sponge)));
  const icing = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.1, 20, 1, false, 0, angle), toon(PALETTE.pink));
  icing.position.y = 0.19;
  g.add(icing);
  const cherry = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.08, 12, 10), toon(PALETTE.rose)), 0.012);
  cherry.position.set(Math.sin(angle / 2) * 0.28, 0.3, Math.cos(angle / 2) * 0.28);
  g.add(cherry);
  g.rotation.x = 0.5;
  return g;
}

/** Llamita simple (esfera alargada naranja + núcleo claro) para velas de los microjuegos. */
export function flame(): THREE.Group {
  const g = new THREE.Group();
  const outer = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), new THREE.MeshBasicMaterial({ color: '#ffa53c' }));
  outer.scale.set(1, 1.7, 1);
  g.add(outer);
  const inner = new THREE.Mesh(new THREE.SphereGeometry(0.05, 10, 8), new THREE.MeshBasicMaterial({ color: '#fff4c2' }));
  inner.scale.set(1, 1.6, 1);
  inner.position.set(0, -0.03, 0.05);
  g.add(inner);
  return g;
}

/** Vela rayada con llama (la llama es `userData.flame`). */
export function candle(color: string, h = 0.7): THREE.Group {
  const g = new THREE.Group();
  const body = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, h, 16), toon(color)), 0.014);
  body.position.y = h / 2;
  g.add(body);
  for (let y = 0.15; y < h - 0.05; y += 0.18) {
    const s = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.014, 6, 16), toon('#ffffff'));
    s.rotation.x = Math.PI / 2;
    s.position.y = y;
    g.add(s);
  }
  const f = flame();
  f.position.y = h + 0.14;
  g.add(f);
  g.userData.flame = f;
  return g;
}

/** Pastel redondo de un piso (para los niveles de velas). */
export function roundCake(radius = 1.4): THREE.Group {
  const g = new THREE.Group();
  const sponge = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, 0.8, 40), toon(PALETTE.sponge)), 0.02);
  sponge.position.y = 0.4;
  g.add(sponge);
  const icing = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(radius * 1.03, radius * 1.03, 0.16, 40), toon(PALETTE.pink)), 0.018);
  icing.position.y = 0.84;
  g.add(icing);
  return g;
}

export function sphere(color: string, r = 0.3) {
  return withOutline(new THREE.Mesh(new THREE.SphereGeometry(r, 20, 16), toon(color)), 0.016);
}

export function box(color: string, w: number, h: number, d: number, radius = 0.06) {
  return withOutline(new THREE.Mesh(new RoundedBoxGeometry(w, h, d, 3, radius), toon(color)), 0.015);
}

/** Estrella 3D (para "atrapa la estrella" y la piñata). */
export function star3D(color = PALETTE.butter, r = 0.35): THREE.Mesh {
  const s = new THREE.Shape();
  for (let k = 0; k < 10; k++) {
    const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
    const rr = k % 2 ? r * 0.45 : r;
    if (k === 0) s.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
    else s.lineTo(Math.cos(a) * rr, Math.sin(a) * rr);
  }
  const geo = new THREE.ExtrudeGeometry(s, { depth: r * 0.3, bevelEnabled: true, bevelSize: r * 0.1, bevelThickness: r * 0.1, bevelSegments: 2 });
  geo.center();
  return withOutline(new THREE.Mesh(geo, toon(color)), 0.015);
}
