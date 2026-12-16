import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import fontData from 'three/examples/fonts/helvetiker_bold.typeface.json';
import gsap from 'gsap';
import { PALETTE, toon, withOutline, heartGeometry } from './toon';

export type MenuAction = 'play' | 'letter';

interface Button {
  root: THREE.Group;
  /** la "tecla" que se hunde al presionar (la base oscura se queda quieta) */
  cap: THREE.Group;
  action: MenuAction;
  width: number;
  hovered: boolean;
}

const SPECS: { action: MenuAction; label: string; color: string; icon: 'play' | 'heart' }[] = [
  { action: 'play', label: 'JUGAR', color: PALETTE.pink, icon: 'play' },
  { action: 'letter', label: 'VER CARTA', color: PALETTE.sky, icon: 'heart' },
];

/**
 * Menú de botones 3D tipo "tecla de juguete": base oscura + tecla de color con texto en relieve.
 *
 * Vive pegado a la cámara (hijo de ella), así siempre queda encuadrado aunque la escena gire,
 * pero sigue siendo 3D de verdad: recibe la luz de la escena y pasa por el shader ASCII.
 */
export class Menu3D {
  readonly group = new THREE.Group();
  private readonly buttons: Button[] = [];
  private shown = false;
  private readonly depth = 3.2;

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    const font = new FontLoader().parse(fontData as never);
    for (const spec of SPECS) this.buttons.push(this.makeButton(font, spec));
    this.group.visible = false;
    camera.add(this.group);
  }

  private makeButton(font: ReturnType<FontLoader['parse']>, spec: (typeof SPECS)[number]): Button {
    const text = new TextGeometry(spec.label, {
      font,
      size: 0.13,
      depth: 0.035,
      curveSegments: 6,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.006,
      bevelSegments: 2,
    });
    text.computeBoundingBox();
    const tw = text.boundingBox!.max.x - text.boundingBox!.min.x;
    const iconW = 0.16;
    const gap = 0.07;
    const pad = 0.2;
    const width = tw + iconW + gap + pad * 2;
    const height = 0.42;
    const depth = 0.18;

    const root = new THREE.Group();
    // base oscura: da la sensación de tecla que "sobresale"
    const base = withOutline(new THREE.Mesh(new RoundedBoxGeometry(width, height, depth * 0.6, 4, 0.1), toon(PALETTE.ink)), 0.01);
    base.position.set(0, -0.05, -0.06);
    root.add(base);

    const cap = new THREE.Group();
    const body = withOutline(new THREE.Mesh(new RoundedBoxGeometry(width, height, depth, 4, 0.1), toon(spec.color)), 0.012);
    cap.add(body);

    const left = -width / 2 + pad;
    const label = withOutline(new THREE.Mesh(text, toon('#ffffff')), 0.006);
    label.position.set(left + iconW + gap - text.boundingBox!.min.x, -0.065, depth / 2 - 0.01);
    cap.add(label);

    const iconGeo =
      spec.icon === 'play'
        ? new THREE.ExtrudeGeometry(
            new THREE.Shape([new THREE.Vector2(-0.06, -0.08), new THREE.Vector2(0.09, 0), new THREE.Vector2(-0.06, 0.08)]),
            { depth: 0.035, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.012, bevelSegments: 2 },
          )
        : new THREE.ExtrudeGeometry(heartGeometry(0.09).parameters.shapes as THREE.Shape, {
            depth: 0.035,
            bevelEnabled: true,
            bevelThickness: 0.008,
            bevelSize: 0.01,
            bevelSegments: 2,
          });
    const icon = withOutline(new THREE.Mesh(iconGeo, toon('#ffffff')), 0.006);
    icon.position.set(left + iconW / 2, 0, depth / 2 - 0.01);
    cap.add(icon);

    root.add(cap);
    this.group.add(root);
    return { root, cap, action: spec.action, width, hovered: false };
  }

  /** Acomoda los botones según la pantalla: lado a lado en horizontal, uno sobre otro en vertical. */
  layout(aspect: number) {
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * this.depth;
    const halfW = halfH * aspect;
    const gap = 0.28;
    const total = this.buttons.reduce((s, b) => s + b.width, 0) + gap;
    // pantalla horizontal → lado a lado (escalando si hace falta); vertical → uno sobre otro
    const sideBySide = aspect >= 1;
    let scale = 1;
    if (sideBySide) {
      scale = Math.min(0.7, (halfW * 2 * 0.6) / total);
      let x = -total / 2;
      for (const b of this.buttons) {
        b.root.position.set(x + b.width / 2, 0, 0);
        x += b.width + gap;
      }
    } else {
      const widest = Math.max(...this.buttons.map((b) => b.width));
      scale = Math.min(1, (halfW * 2 * 0.8) / widest);
      this.buttons.forEach((b, i) => b.root.position.set(0, -i * 0.58, 0));
    }
    this.group.scale.setScalar(scale);
    // abajo, sin tapar a las figuritas (horizontal) ni al pastel (vertical)
    this.group.position.set(0, -halfH * (sideBySide ? 0.8 : 0.42), -this.depth);
  }

  get visible() {
    return this.shown;
  }

  show() {
    this.shown = true;
    this.group.visible = true;
    this.buttons.forEach((b, i) => {
      gsap.fromTo(
        b.root.scale,
        { x: 0.001, y: 0.001, z: 0.001 },
        { x: 1, y: 1, z: 1, duration: 0.9, delay: 0.15 + i * 0.12, ease: 'elastic.out(1, 0.5)', overwrite: true },
      );
    });
  }

  hide() {
    this.shown = false;
    gsap.to(
      this.buttons.map((b) => b.root.scale),
      { x: 0.001, y: 0.001, z: 0.001, duration: 0.25, ease: 'back.in(2)', overwrite: true, onComplete: () => void (this.group.visible = this.shown) },
    );
  }

  private pick(raycaster: THREE.Raycaster): Button | null {
    if (!this.shown) return null;
    const hit = raycaster.intersectObjects(this.buttons.map((b) => b.root), true)[0];
    if (!hit) return null;
    return this.buttons.find((b) => {
      let o: THREE.Object3D | null = hit.object;
      while (o && o !== b.root) o = o.parent;
      return o === b.root;
    }) ?? null;
  }

  /** Devuelve la acción si el toque cayó en un botón (con animación de "tecla presionada"). */
  press(raycaster: THREE.Raycaster): MenuAction | null {
    const b = this.pick(raycaster);
    if (!b) return null;
    gsap.timeline()
      .to(b.cap.position, { z: -0.07, duration: 0.08, ease: 'power2.out' })
      .to(b.cap.position, { z: 0, duration: 0.4, ease: 'elastic.out(1.2, 0.4)' });
    return b.action;
  }

  /** Hover con mouse: la tecla sube un poquito. Devuelve si hay un botón bajo el puntero. */
  hover(raycaster: THREE.Raycaster): boolean {
    const over = this.pick(raycaster);
    for (const b of this.buttons) {
      const h = b === over;
      if (h !== b.hovered) {
        b.hovered = h;
        gsap.to(b.cap.position, { z: h ? 0.05 : 0, duration: 0.2, overwrite: true });
        gsap.to(b.cap.scale, { x: h ? 1.05 : 1, y: h ? 1.05 : 1, z: 1, duration: 0.2, overwrite: true });
      }
    }
    return !!over;
  }

  update(t: number) {
    if (!this.shown) return;
    // flotan un poquito, desfasados: se sienten vivos
    this.buttons.forEach((b, i) => {
      b.root.rotation.x = Math.sin(t * 1.4 + i) * 0.06;
      b.root.rotation.z = Math.sin(t * 1.1 + i * 2) * 0.025;
    });
  }
}
