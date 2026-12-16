import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import { Menu3D, type MenuAction } from './Menu3D';
import gsap from 'gsap';
import type { Scene3D } from '../engine/Stage';
import { Confetti } from '../fx/Confetti';
import { PALETTE, toon, withOutline, roundedCylinder, sparkleGeometry, heartGeometry } from './toon';

interface Candle {
  group: THREE.Group;
  flame: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  life: number;
  lit: boolean;
  seed: number;
}

interface Floater {
  obj: THREE.Object3D;
  base: THREE.Vector3;
  seed: number;
  billboard: boolean;
  speed: number;
  /** desplazamiento vertical extra (los globos reaparecen subiendo desde abajo) */
  rise: number;
}

interface Figure {
  root: THREE.Group;
  /** pivote interno: el rebote/salto se anima aquí, sin pelear con la posición del grupo */
  body: THREE.Group;
  baseScale: number;
  seed: number;
  busy: boolean;
}

/**
 * Trazos de cada dígito (alto 1, centrado en x) para las velas con forma de número.
 * `smooth` = curva suave; si no, segmentos rectos con esquinas redondeadas.
 */
type Stroke = { pts: [number, number][]; smooth: boolean };
const DIGIT_STROKES: Record<string, Stroke[]> = {
  '0': [{ smooth: true, pts: [[0, 0], [0.3, 0.1], [0.36, 0.5], [0.3, 0.9], [0, 1], [-0.3, 0.9], [-0.36, 0.5], [-0.3, 0.1], [0, 0]] }],
  '1': [
    { smooth: false, pts: [[0, 0], [0, 1]] },
    { smooth: false, pts: [[0, 1], [-0.22, 0.8]] },
  ],
  '2': [
    { smooth: true, pts: [[-0.32, 0.72], [-0.2, 0.93], [0.02, 1], [0.24, 0.93], [0.32, 0.72], [0.2, 0.48], [-0.08, 0.24], [-0.33, 0.02]] },
    { smooth: false, pts: [[-0.33, 0.02], [0.34, 0.02]] },
  ],
  '3': [{ smooth: true, pts: [[-0.3, 0.88], [0, 1], [0.28, 0.88], [0.25, 0.62], [-0.02, 0.52], [0.28, 0.4], [0.3, 0.12], [0, 0], [-0.3, 0.12]] }],
  '4': [{ smooth: false, pts: [[0.15, 0], [0.15, 1], [-0.33, 0.32], [0.35, 0.32]] }],
  '5': [
    { smooth: false, pts: [[0.3, 1], [-0.25, 1], [-0.28, 0.56]] },
    { smooth: true, pts: [[-0.28, 0.56], [0.05, 0.62], [0.3, 0.42], [0.25, 0.12], [0, 0], [-0.3, 0.1]] },
  ],
  '6': [{ smooth: true, pts: [[0.25, 0.95], [0, 1], [-0.3, 0.75], [-0.32, 0.3], [-0.15, 0.02], [0.15, 0.02], [0.32, 0.28], [0.2, 0.52], [-0.1, 0.55], [-0.3, 0.35]] }],
  '7': [{ smooth: false, pts: [[-0.32, 1], [0.33, 1], [-0.08, 0]] }],
  '8': [{ smooth: true, pts: [[0, 0.52], [0.27, 0.72], [0.22, 0.95], [0, 1], [-0.22, 0.95], [-0.27, 0.72], [0, 0.52], [0.32, 0.3], [0.25, 0.05], [0, 0], [-0.25, 0.05], [-0.32, 0.3], [0, 0.52]] }],
  '9': [{ smooth: true, pts: [[-0.25, 0.05], [0, 0], [0.3, 0.25], [0.32, 0.7], [0.15, 0.98], [-0.15, 0.98], [-0.32, 0.72], [-0.2, 0.48], [0.1, 0.45], [0.3, 0.65]] }],
};

/** Dónde se paran las figuritas: grupo a la izquierda del pastel (la derecha es del regalo). */
const FIGURE_SPOTS: [number, number, number][] = [
  // [x, z, giro]: fila en diagonal junto al plato. Cada una corrida ~0.6 en x respecto a la
  // anterior, así desde la cámara ninguna tapa a otra (antes Usagi quedaba detrás de Chiikawa).
  // El orden sigue a los archivos: figura1 Usagi, figura2 Chiikawa, figura3, figura4 Hachiware.
  [-2.42, 1.2, 0.35],
  [-1.8, 1.45, 0.3],
  [-1.18, 1.75, 0.25],
  [-3.05, 0.95, 0.45],
];

interface Balloon {
  group: THREE.Group;
  floater: Floater;
  popped: boolean;
}

export interface CakeEvents {
  onCandleOut?: (remaining: number) => void;
  onAllOut?: () => void;
  onGiftOpened?: () => void;
  onTap?: () => void;
  onBalloonPop?: () => void;
  onFigureTap?: () => void;
  onMenu?: (action: MenuAction) => void;
}

const FLAME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const FLAME_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uLean;
  varying vec2 vUv;
  void main() {
    vec2 p = vUv - vec2(0.5, 0.3);
    float y = p.y;
    float up = max(y, 0.0);
    p.x -= uLean * up * 1.1;                                   // se inclina al soplar
    p.x += sin(uTime * 13.0 + uSeed) * 0.07 * up;              // titileo
    float r = 0.17;
    float k = clamp(y / 0.6, 0.0, 1.0);
    float width = y < 0.0 ? sqrt(max(r * r - y * y, 0.0)) : r * pow(1.0 - k, 0.85);
    float d = abs(p.x) - width;
    float alpha = smoothstep(0.02, -0.02, d);
    float inner = smoothstep(0.0, -0.08, d) * (1.0 - k * 0.6);
    vec3 col = mix(vec3(1.0, 0.5, 0.18), vec3(1.0, 0.98, 0.8), inner);
    gl_FragColor = vec4(col, alpha);
    #include <colorspace_fragment>
  }
`;

export class CakeScene implements Scene3D {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
  readonly clearColor = new THREE.Color(PALETTE.cream);
  readonly controls: OrbitControls;

  /** 0..1, lo escribe main.ts cada frame (micrófono o botón). */
  blowStrength = 0;

  private readonly candles: Candle[] = [];
  private readonly floaters: Floater[] = [];
  private readonly balloons: Balloon[] = [];
  private readonly figures: Figure[] = [];
  private readonly menu: Menu3D;
  private readonly confetti = new Confetti();
  private readonly glow = new THREE.PointLight('#ffb35c', 0, 5, 1.5);
  private readonly gift = new THREE.Group();
  private readonly giftLid = new THREE.Group();
  private readonly raycaster = new THREE.Raycaster();
  private readonly hearts: { mesh: THREE.Mesh; vel: THREE.Vector3; spin: number }[] = [];

  private state: 'lit' | 'out' | 'gift' | 'opened' = 'lit';
  /** El regalo solo se puede abrir cuando terminó de aparecer. */
  private giftReady = false;
  private distance = 7.2;
  private giftDistance = 7.6;

  constructor(
    private readonly dom: HTMLElement,
    /** número → velas clásicas; string de dígitos ("21") → velas con forma de número */
    candles: number | string,
    private readonly events: CakeEvents = {},
  ) {
    this.camera.position.set(0, 2.5, this.distance);
    this.controls = new OrbitControls(this.camera, dom);
    // un poco alto (el pastel baja y deja aire al título) y a la izquierda (entran las figuritas)
    this.controls.target.set(-0.55, 1.4, 0);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.minPolarAngle = 0.75;
    this.controls.maxPolarAngle = 1.45;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.7;
    this.controls.rotateSpeed = 0.6;

    // el menú cuelga de la cámara: la cámara tiene que estar en la escena para que se dibuje
    this.scene.add(this.camera);
    this.menu = new Menu3D(this.camera);

    this.buildLights();
    this.buildCake(candles);
    this.buildBalloons();
    this.buildSparkles();
    this.buildGift();
    this.scene.add(this.confetti.mesh);
    this.bindTaps();
  }

  // ───────────────────────── construcción ─────────────────────────

  private buildLights() {
    this.scene.add(new THREE.HemisphereLight('#fff6e5', '#f2c6a8', 1.7));
    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(3, 6, 4);
    this.scene.add(sun);
    this.glow.position.set(0, 2.7, 0);
    this.scene.add(this.glow);
  }

  private buildCake(candles: number | string) {
    const cake = new THREE.Group();
    this.scene.add(cake);

    // sombra de contacto suave (textura radial)
    cake.add(this.contactShadow(4.4, 0.22));

    const plate = withOutline(new THREE.Mesh(roundedCylinder(1.75, 0.08, 0.03), toon('#fffaf2')), 0.02);
    cake.add(plate);

    // piso 1 + glaseado rosa con chorreados
    const tier1 = withOutline(new THREE.Mesh(roundedCylinder(1.28, 0.9, 0.1), toon(PALETTE.sponge)));
    tier1.position.y = 0.07;
    cake.add(tier1);

    const icing1 = withOutline(new THREE.Mesh(roundedCylinder(1.33, 0.17, 0.07), toon(PALETTE.pink)));
    icing1.position.y = 0.88;
    cake.add(icing1);
    this.addDrips(cake, 1.29, 0.93, 22, 0.085, PALETTE.pink);

    // piso 2 + glaseado amarillo
    const tier2 = withOutline(new THREE.Mesh(roundedCylinder(0.86, 0.7, 0.09), toon(PALETTE.vanilla)));
    tier2.position.y = 1.02;
    cake.add(tier2);

    const icing2 = withOutline(new THREE.Mesh(roundedCylinder(0.9, 0.14, 0.06), toon(PALETTE.butter)));
    icing2.position.y = 1.64;
    cake.add(icing2);
    this.addDrips(cake, 0.87, 1.67, 16, 0.07, PALETTE.butter);

    // copitos de crema
    this.addDollops(cake, 1.12, 1.06, 14, 0.11, '#ffffff');
    this.addDollops(cake, 0.74, 1.78, 12, 0.075, PALETTE.vanilla);

    // chispitas sobre ambos glaseados
    this.addSprinkles(cake);

    // velas: un string de dígitos ("21") son velas con forma de número; un número, velas clásicas
    const colors = [PALETTE.sky, PALETTE.pink, PALETTE.mint, PALETTE.lilac, PALETTE.butter];
    if (typeof candles === 'string') {
      const digits = [...candles];
      digits.forEach((d, i) => {
        const x = (i - (digits.length - 1) / 2) * 0.62;
        cake.add(this.makeNumberCandle(d, x, [PALETTE.rose, '#7fc0f0', PALETTE.mint][i % 3], i));
      });
      return;
    }
    const ringR = candles === 1 ? 0 : Math.min(0.52, 0.22 + candles * 0.035);
    for (let i = 0; i < candles; i++) {
      const a = (i / candles) * Math.PI * 2 + 0.3;
      cake.add(this.makeCandle(Math.cos(a) * ringR, Math.sin(a) * ringR, colors[i % colors.length], i));
    }
  }

  private contactShadow(size: number, opacity: number) {
    const c = document.createElement('canvas');
    c.width = c.height = 128;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    grad.addColorStop(0, 'rgba(91,58,41,1)');
    grad.addColorStop(1, 'rgba(91,58,41,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(size, size),
      new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity, depthWrite: false }),
    );
    m.rotation.x = -Math.PI / 2;
    m.position.y = -0.005;
    m.raycast = () => {}; // la sombra no es "el regalo": tocar el piso no debe abrirlo
    return m;
  }

  private addDrips(parent: THREE.Object3D, radius: number, topY: number, count: number, r: number, color: string) {
    const mat = toon(color);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.1;
      const len = 0.06 + Math.random() * 0.26;
      const geo = new THREE.CapsuleGeometry(r, len, 6, 12);
      const drip = withOutline(new THREE.Mesh(geo, mat), 0.016);
      drip.position.set(Math.cos(a) * radius, topY - len / 2, Math.sin(a) * radius);
      parent.add(drip);
    }
  }

  private addDollops(parent: THREE.Object3D, radius: number, y: number, count: number, r: number, color: string) {
    const mat = toon(color);
    const geo = new THREE.SphereGeometry(r, 20, 14);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const d = withOutline(new THREE.Mesh(geo, mat), 0.016);
      d.position.set(Math.cos(a) * radius, y, Math.sin(a) * radius);
      d.scale.set(1, 0.8, 1);
      parent.add(d);
    }
  }

  private addSprinkles(parent: THREE.Object3D) {
    const count = 160;
    const mesh = new THREE.InstancedMesh(new THREE.CapsuleGeometry(0.016, 0.05, 3, 6), toon('#ffffff'), count);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    const palette = [PALETTE.sky, PALETTE.rose, PALETTE.mint, PALETTE.lilac, '#ffffff', PALETTE.butter];
    for (let i = 0; i < count; i++) {
      const onTop = i % 3 === 0;
      const a = Math.random() * Math.PI * 2;
      const r = onTop ? 0.55 + Math.random() * 0.25 : 0.98 + Math.random() * 0.28;
      dummy.position.set(Math.cos(a) * r, onTop ? 1.785 : 1.055, Math.sin(a) * r);
      dummy.rotation.set(Math.PI / 2, 0, Math.random() * Math.PI);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.set(palette[i % palette.length]));
    }
    parent.add(mesh);
  }

  private makeCandle(x: number, z: number, color: string, seed: number): THREE.Group {
    const group = new THREE.Group();
    group.position.set(x, 1.76, z);

    const body = withOutline(new THREE.Mesh(roundedCylinder(0.06, 0.5, 0.025, 16), toon(color)), 0.014);
    group.add(body);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.012, 6, 16), toon('#ffffff'));
    stripe.rotation.x = Math.PI / 2;
    for (const y of [0.14, 0.27, 0.4]) {
      const s = stripe.clone();
      s.position.y = y;
      group.add(s);
    }
    this.addFlame(group, 0.5, seed);
    return group;
  }

  /**
   * Vela con forma de número, como las de cera de verdad: cada trazo del dígito es un tubo
   * redondeado (normales suaves → el contorno café se ve limpio, a diferencia de un texto 3D).
   */
  private makeNumberCandle(digit: string, x: number, color: string, seed: number): THREE.Group {
    const strokes = DIGIT_STROKES[digit] ?? DIGIT_STROKES['1'];
    const H = 0.95;
    const R = 0.085;
    const group = new THREE.Group();
    group.position.set(x, 1.78, 0.1);
    const mat = toon(color);
    const capGeo = new THREE.SphereGeometry(R, 16, 12);
    let top = new THREE.Vector3(0, 0, 0);

    for (const { pts, smooth } of strokes) {
      const v = pts.map(([px, py]) => new THREE.Vector3(px * H, py * H, 0));
      for (const p of v) if (p.y > top.y) top = p.clone();
      const pieces = smooth ? [new THREE.CatmullRomCurve3(v, false, 'centripetal')] : v.slice(1).map((p, k) => new THREE.LineCurve3(v[k], p));
      for (const curve of pieces) {
        group.add(withOutline(new THREE.Mesh(new THREE.TubeGeometry(curve, smooth ? 64 : 8, R, 14, false), mat), 0.014));
      }
      // tapas redondas en los extremos (y en las esquinas de los trazos rectos)
      for (const p of smooth ? [v[0], v[v.length - 1]] : v) {
        const cap = withOutline(new THREE.Mesh(capGeo, mat), 0.014);
        cap.position.copy(p);
        group.add(cap);
      }
      // chispitas blancas sobre la vela
      if (smooth) {
        const curve = pieces[0];
        for (let k = 1; k < 6; k++) {
          const dot = new THREE.Mesh(new THREE.SphereGeometry(0.022, 8, 6), toon('#ffffff'));
          dot.position.copy(curve.getPointAt(k / 6)).add(new THREE.Vector3(0, 0, R * 0.9));
          group.add(dot);
        }
      }
    }
    this.addFlame(group, top.y + R, seed, top.x);
    return group;
  }

  /** Mecha + llama (la misma lógica de soplido sirve para velas clásicas y de número). */
  private addFlame(group: THREE.Group, topY: number, seed: number, x = 0) {
    const wick = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.07), new THREE.MeshBasicMaterial({ color: PALETTE.ink }));
    wick.position.set(x, topY + 0.03, 0);
    group.add(wick);

    const flame = new THREE.Mesh(
      new THREE.PlaneGeometry(0.2, 0.36),
      new THREE.ShaderMaterial({
        uniforms: { uTime: { value: 0 }, uSeed: { value: seed * 1.7 }, uLean: { value: 0 } },
        vertexShader: FLAME_VERT,
        fragmentShader: FLAME_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    );
    flame.position.set(x, topY + 0.06 + 0.36 * 0.2, 0);
    group.add(flame);

    this.candles.push({ group, flame, life: 1, lit: true, seed });
  }

  private buildBalloons() {
    const spots: [number, number, number, string][] = [
      [-2.7, 2.7, -1.4, PALETTE.pink],
      [2.9, 3.1, -1.8, PALETTE.sky],
      [-1.5, 3.8, -2.7, PALETTE.butter],
      [1.5, 4.0, -2.9, PALETTE.lilac],
      [-3.5, 1.7, -0.4, PALETTE.mint],
    ];
    for (const [x, y, z, color] of spots) {
      const g = new THREE.Group();
      const ball = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.5, 32, 24), toon(color)), 0.025);
      ball.scale.set(1, 1.18, 1);
      g.add(ball);
      const knot = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.12, 12), toon(color)), 0.015);
      knot.position.y = -0.63;
      g.add(knot);
      const shine = new THREE.Mesh(new THREE.CircleGeometry(0.09, 16), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
      shine.position.set(-0.2, 0.25, 0.43);
      shine.scale.set(0.7, 1.2, 1);
      g.add(shine);
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(0, -0.68, 0),
        new THREE.Vector3(0.12, -1.2, 0),
        new THREE.Vector3(-0.1, -1.8, 0),
        new THREE.Vector3(0.05, -2.5, 0),
      ]);
      const string = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(24)),
        new THREE.LineBasicMaterial({ color: PALETTE.ink }),
      );
      // el umbral de raycast de las líneas es 1 unidad: el hilo "robaría" toques (¡incluso al regalo!)
      string.raycast = () => {};
      g.add(string);
      g.position.set(x, y, z);
      this.scene.add(g);
      const floater: Floater = { obj: g, base: g.position.clone(), seed: Math.random() * 10, billboard: false, speed: 0.8, rise: 0 };
      this.floaters.push(floater);
      this.balloons.push({ group: g, floater, popped: false });
    }
  }

  private buildSparkles() {
    const star = sparkleGeometry(0.13);
    const square = new THREE.PlaneGeometry(0.09, 0.09);
    const colors = ['#ffffff', PALETTE.butter, PALETTE.pink, PALETTE.sky, PALETTE.mint];
    for (let i = 0; i < 46; i++) {
      const isStar = i % 2 === 0;
      const mesh = new THREE.Mesh(
        isStar ? star : square,
        new THREE.MeshBasicMaterial({ color: isStar ? (i % 4 === 0 ? '#ffffff' : PALETTE.butter) : colors[i % colors.length], side: THREE.DoubleSide }),
      );
      const a = Math.random() * Math.PI * 2;
      const r = 2.6 + Math.random() * 3;
      mesh.position.set(Math.cos(a) * r, 0.3 + Math.random() * 4.6, Math.sin(a) * r - 0.5);
      mesh.scale.setScalar(0.7 + Math.random() * 0.8);
      this.scene.add(mesh);
      this.floaters.push({ obj: mesh, base: mesh.position.clone(), seed: Math.random() * 10, billboard: true, speed: 1 + Math.random(), rise: 0 });
    }
  }

  private buildGift() {
    const g = this.gift;
    const blue = toon(PALETTE.sky);
    const pink = toon(PALETTE.pink);

    const body = withOutline(new THREE.Mesh(new RoundedBoxGeometry(0.9, 0.72, 0.9, 4, 0.06), blue));
    body.position.y = 0.36;
    g.add(body);
    for (const [w, d] of [[0.94, 0.2], [0.2, 0.94]]) {
      const band = new THREE.Mesh(new RoundedBoxGeometry(w, 0.73, d, 2, 0.03), pink);
      band.position.y = 0.36;
      g.add(band);
    }

    const lid = this.giftLid;
    lid.position.y = 0.72;
    const lidBox = withOutline(new THREE.Mesh(new RoundedBoxGeometry(1.0, 0.22, 1.0, 4, 0.06), blue));
    lidBox.position.y = 0.11;
    lid.add(lidBox);
    for (const [w, d] of [[1.04, 0.2], [0.2, 1.04]]) {
      const band = new THREE.Mesh(new RoundedBoxGeometry(w, 0.23, d, 2, 0.03), pink);
      band.position.y = 0.11;
      lid.add(band);
    }
    for (const side of [-1, 1]) {
      const loop = withOutline(new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.055, 12, 24), pink), 0.016);
      loop.position.set(side * 0.15, 0.32, 0);
      loop.rotation.set(0, 0, side * 0.6);
      loop.scale.set(1, 0.7, 1);
      lid.add(loop);
    }
    const knot = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.08, 16, 12), pink), 0.016);
    knot.position.y = 0.27;
    lid.add(knot);
    g.add(lid);

    g.add(this.contactShadow(1.8, 0.2));
    g.position.set(2.35, 0, 0.7);
    g.rotation.y = -0.5;
    g.scale.setScalar(0.0001);
    g.visible = false;
    this.scene.add(g);
  }

  /** Pone las figuritas junto al pastel (modelos ya cargados por `loadFigureModels`). */
  addFigures(models: THREE.Group[]) {
    models.forEach((model, i) => {
      const body = new THREE.Group();
      body.add(model.clone());
      const root = new THREE.Group();
      root.add(body);
      root.add(this.contactShadow(1.1, 0.22));
      const [x, z, rotY] = FIGURE_SPOTS[i % FIGURE_SPOTS.length];
      const baseScale = 0.74 + (i % 2) * 0.06; // más bajitas que el pastel: se ven como sus invitadas
      root.position.set(x, 0, z);
      root.rotation.y = rotY;
      body.scale.setScalar(0.0001);
      this.scene.add(root);
      const fig: Figure = { root, body, baseScale, seed: i * 1.7, busy: true };
      this.figures.push(fig);
      // entrada: aparecen con un rebote, uno tras otro
      gsap.to(body.scale, {
        x: baseScale,
        y: baseScale,
        z: baseScale,
        duration: 1.1,
        delay: 0.3 + i * 0.18,
        ease: 'elastic.out(1, 0.5)',
        onComplete: () => (fig.busy = false),
      });
    });
  }

  /** Saltito con giro (al tocarlas o al apagar las velas). */
  private hopFigure(f: Figure, spin = true, delay = 0) {
    if (f.busy) return;
    f.busy = true;
    const s = f.baseScale;
    const tl = gsap.timeline({ delay, onComplete: () => void (f.busy = false) });
    tl.to(f.body.scale, { x: s * 1.18, y: s * 0.8, z: s * 1.18, duration: 0.12, ease: 'power2.out' })
      .to(f.body.scale, { x: s * 0.9, y: s * 1.15, z: s * 0.9, duration: 0.14 })
      .to(f.body.position, { y: 0.55, duration: 0.32, ease: 'power2.out' }, '<')
      .to(f.body.rotation, { y: spin ? `+=${Math.PI * 2}` : '+=0', duration: 0.6, ease: 'power2.inOut' }, '<')
      .to(f.body.position, { y: 0, duration: 0.3, ease: 'power2.in' })
      .to(f.body.scale, { x: s * 1.15, y: s * 0.85, z: s * 1.15, duration: 0.08 })
      .to(f.body.scale, { x: s, y: s, z: s, duration: 0.45, ease: 'elastic.out(1.2, 0.4)' });
  }

  private hitFigure(x: number, y: number): Figure | null {
    if (!this.figures.length) return null;
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(this.figures.map((f) => f.body), true)[0];
    if (!hit) return null;
    return this.figures.find((f) => {
      let o: THREE.Object3D | null = hit.object;
      while (o && o !== f.body) o = o.parent;
      return o === f.body;
    }) ?? null;
  }

  // ───────────────────────── interacción ─────────────────────────

  private bindTaps() {
    let downX = 0;
    let downY = 0;
    let downT = 0;
    this.dom.addEventListener('pointerdown', (e) => {
      downX = e.clientX;
      downY = e.clientY;
      downT = performance.now();
    });
    this.dom.addEventListener('pointerup', (e) => {
      if (!this.active) return;
      const moved = Math.hypot(e.clientX - downX, e.clientY - downY);
      if (moved < 8 && performance.now() - downT < 450) this.tap(e.clientX, e.clientY);
    });
    this.dom.addEventListener('pointermove', (e) => {
      if (!this.active) return;
      if (e.pointerType === 'mouse' && this.menu.visible) {
        this.dom.style.cursor = this.menu.hover(this.rayAt(e.clientX, e.clientY)) ? 'pointer' : '';
        return;
      }
      if (this.state !== 'gift' || !this.giftReady || e.pointerType !== 'mouse') return;
      this.dom.style.cursor = this.hitGift(e.clientX, e.clientY) ? 'pointer' : '';
    });
  }

  private hitGift(x: number, y: number) {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster.intersectObject(this.gift, true).length > 0;
  }

  private hitBalloon(x: number, y: number): Balloon | null {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const live = this.balloons.filter((b) => !b.popped);
    const hit = this.raycaster.intersectObjects(live.map((b) => b.group), true)[0];
    if (!hit) return null;
    return live.find((b) => {
      let o: THREE.Object3D | null = hit.object;
      while (o && o !== b.group) o = o.parent;
      return o === b.group;
    }) ?? null;
  }

  /** ¡Pop! Confeti del color del globo, y a los pocos segundos vuelve a subir otro. */
  private popBalloon(b: Balloon) {
    b.popped = true;
    const pos = new THREE.Vector3();
    b.group.getWorldPosition(pos);
    gsap.to(b.group.scale, {
      x: 1.35,
      y: 1.35,
      z: 1.35,
      duration: 0.08,
      ease: 'power2.out',
      onComplete: () => {
        b.group.visible = false;
        this.confetti.burst(pos, 120, 0.75);
      },
    });
    this.events.onBalloonPop?.();
    gsap.delayedCall(6 + Math.random() * 3, () => {
      b.group.scale.setScalar(1);
      b.group.visible = true;
      b.floater.rise = -7;
      gsap.to(b.floater, { rise: 0, duration: 3.5, ease: 'power2.out', onComplete: () => (b.popped = false) });
    });
  }

  private rayAt(x: number, y: number) {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    return this.raycaster;
  }

  /** El pastel deja de escuchar toques y arrastres mientras otra escena (el juego) usa el canvas. */
  private active = true;
  setActive(on: boolean) {
    this.active = on;
    this.controls.enabled = on;
    if (!on) this.dom.style.cursor = '';
  }

  showMenu() {
    this.menu.show();
  }

  hideMenu() {
    this.menu.hide();
    this.dom.style.cursor = '';
  }

  private tap(x: number, y: number) {
    // el menú va primero: está "encima" de todo, pegado a la cámara
    if (this.menu.visible) {
      const action = this.menu.press(this.rayAt(x, y));
      if (action) {
        this.events.onMenu?.(action);
        return;
      }
    }
    // el regalo manda: es el paso que hace avanzar la historia
    if (this.state === 'gift' && this.giftReady && this.hitGift(x, y)) {
      this.openGift();
      return;
    }
    // las figuritas saltan cuando las tocan
    const fig = this.hitFigure(x, y);
    if (fig) {
      this.hopFigure(fig);
      this.events.onFigureTap?.();
      return;
    }
    // los globos se pueden reventar en cualquier momento
    const balloon = this.hitBalloon(x, y);
    if (balloon) {
      this.popBalloon(balloon);
      return;
    }
    if (this.state === 'out' || this.state === 'gift' || this.state === 'opened') {
      // cada toque es una mini fiesta
      const origin = new THREE.Vector3((Math.random() - 0.5) * 2, 2.2, (Math.random() - 0.5) * 1.2);
      this.confetti.burst(origin, 60, 0.7);
      this.events.onTap?.();
    }
  }

  showGift() {
    if (this.state !== 'out') return;
    this.state = 'gift';
    this.gift.visible = true;
    this.controls.autoRotate = false;
    // encuadrar pastel + regalo
    // encuadre de todo el grupo: figuritas, pastel y regalo
    const target = new THREE.Vector3(-0.25, 1.25, 0.3);
    const dir = new THREE.Vector3(0.15, 0.22, 1).normalize();
    const pos = target.clone().addScaledVector(dir, this.giftDistance);
    gsap.to(this.controls.target, { x: target.x, y: target.y, z: target.z, duration: 2, ease: 'power2.inOut' });
    gsap.to(this.camera.position, { x: pos.x, y: pos.y, z: pos.z, duration: 2, ease: 'power2.inOut' });
    gsap.to(this.gift.scale, {
      x: 1,
      y: 1,
      z: 1,
      duration: 1.4,
      ease: 'elastic.out(1, 0.45)',
      delay: 0.4,
      onComplete: () => (this.giftReady = true),
    });
    gsap.from(this.gift.rotation, { y: -4, duration: 1.6, ease: 'power3.out', delay: 0.4 });
  }

  /** Abrir el regalo sin tocarlo (teclado en PC). Solo si ya está listo para abrirse. */
  tryOpenGift() {
    if (this.state === 'gift' && this.giftReady) this.openGift();
  }

  private openGift() {
    this.state = 'opened';
    this.dom.style.cursor = '';
    const lid = this.giftLid;
    const tl = gsap.timeline();
    tl.to(this.gift.scale, { x: 1.12, y: 0.86, z: 1.12, duration: 0.18, ease: 'power2.out' })
      .to(this.gift.scale, { x: 1, y: 1, z: 1, duration: 0.5, ease: 'elastic.out(1.2, 0.4)' })
      .to(lid.position, { y: 2.4, duration: 0.9, ease: 'power3.out' }, 0.18)
      .to(lid.rotation, { x: -0.9, z: 0.6, duration: 0.9, ease: 'power2.out' }, 0.18)
      .to(lid.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.4, ease: 'back.in(2)' }, 0.9);

    // corazones que salen de la caja
    const geo = heartGeometry(0.14);
    const colors = [PALETTE.rose, PALETTE.pink, '#ffffff', PALETTE.lilac];
    const origin = new THREE.Vector3();
    this.gift.getWorldPosition(origin);
    origin.y += 0.8;
    for (let i = 0; i < 26; i++) {
      const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: colors[i % colors.length], side: THREE.DoubleSide, transparent: true }));
      mesh.position.copy(origin);
      mesh.scale.setScalar(0.6 + Math.random() * 0.9);
      this.scene.add(mesh);
      const a = Math.random() * Math.PI * 2;
      this.hearts.push({
        mesh,
        vel: new THREE.Vector3(Math.cos(a) * (0.5 + Math.random()), 2.5 + Math.random() * 2.5, Math.sin(a) * (0.5 + Math.random())),
        spin: (Math.random() - 0.5) * 3,
      });
    }
    this.confetti.burst(origin, 160, 0.8);
    gsap.delayedCall(1.6, () => this.events.onGiftOpened?.());
  }

  private extinguish(c: Candle) {
    c.lit = false;
    c.life = 0;
    gsap.to(c.flame.scale, { x: 0.001, y: 0.001, duration: 0.15 });
    // humito
    const pos = new THREE.Vector3();
    c.flame.getWorldPosition(pos);
    for (let i = 0; i < 4; i++) {
      const puff = new THREE.Mesh(
        new THREE.SphereGeometry(0.05, 10, 8),
        new THREE.MeshBasicMaterial({ color: '#d9cfc7', transparent: true, opacity: 0.85 }),
      );
      puff.position.copy(pos);
      this.scene.add(puff);
      const d = i * 0.12;
      gsap.to(puff.position, { y: pos.y + 0.7 + Math.random() * 0.4, x: pos.x + (Math.random() - 0.5) * 0.3, duration: 1.6, delay: d, ease: 'power1.out' });
      gsap.to(puff.scale, { x: 3, y: 3, z: 3, duration: 1.6, delay: d });
      gsap.to(puff.material, {
        opacity: 0,
        duration: 1.6,
        delay: d,
        onComplete: () => {
          this.scene.remove(puff);
          puff.geometry.dispose();
          puff.material.dispose();
        },
      });
    }
    const remaining = this.candles.filter((k) => k.lit).length;
    this.events.onCandleOut?.(remaining);
    if (remaining === 0) {
      this.state = 'out';
      this.controls.autoRotateSpeed = 1.4;
      const top = new THREE.Vector3(0, 2.3, 0);
      this.confetti.burst(top, 320, 1);
      gsap.delayedCall(0.35, () => this.confetti.burst(top.clone().add(new THREE.Vector3(-0.8, 0, 0)), 140, 0.9));
      gsap.delayedCall(0.7, () => this.confetti.burst(top.clone().add(new THREE.Vector3(0.8, 0, 0)), 140, 0.9));
      // las figuritas celebran: saltan en ola
      this.figures.forEach((f, i) => this.hopFigure(f, true, 0.2 + i * 0.15));
      this.events.onAllOut?.();
    }
  }

  /** Apaga todas las velas de una vez (modo debug / accesibilidad). */
  blowAll() {
    for (const c of this.candles) if (c.lit) this.extinguish(c);
  }

  // ───────────────────────── loop ─────────────────────────

  update(dt: number, t: number) {
    this.controls.update(dt);

    // velas: el soplo inclina todas las llamas y consume la "vida" de una a la vez
    const s = this.state === 'lit' ? this.blowStrength : 0;
    const lit = this.candles.filter((c) => c.lit);
    const victim = lit[0];
    for (const c of this.candles) {
      const u = c.flame.material.uniforms;
      u.uTime.value = t;
      u.uLean.value += (s * (0.7 + 0.3 * Math.sin(t * 9 + c.seed)) - u.uLean.value) * Math.min(1, dt * 10);
      c.flame.quaternion.copy(this.camera.quaternion);
      if (!c.lit) continue;
      // el progreso NUNCA se pierde: soplar a ratos también funciona (nada de velas "tercas")
      if (s > 0.1) c.life -= s * dt * (c === victim ? 4.5 : 0.4);
      const k = Math.max(c.life, 0.2) * (1 - s * 0.3) * (0.94 + Math.sin(t * 20 + c.seed) * 0.06);
      c.flame.scale.set(k, k, 1);
      if (c.life <= 0) this.extinguish(c);
    }
    const litRatio = this.candles.filter((c) => c.lit).length / Math.max(this.candles.length, 1);
    this.glow.intensity = litRatio * (2.4 + Math.sin(t * 17) * 0.3);

    for (const f of this.floaters) {
      f.obj.position.y = f.base.y + Math.sin(t * f.speed + f.seed) * 0.14 + f.rise;
      if (f.billboard) {
        f.obj.quaternion.copy(this.camera.quaternion);
        f.obj.rotateZ(t * 0.4 * f.speed + f.seed);
        const tw = 0.75 + Math.sin(t * 3 * f.speed + f.seed) * 0.25;
        f.obj.scale.setScalar(tw);
      } else {
        f.obj.rotation.z = Math.sin(t * 0.7 + f.seed) * 0.08;
      }
    }

    this.menu.update(t);

    // las figuritas "respiran" (en el grupo raíz, para no pelear con los saltos del cuerpo)
    for (const f of this.figures) {
      const b = Math.sin(t * 2.2 + f.seed);
      f.root.scale.set(1 - b * 0.015, 1 + b * 0.025, 1 - b * 0.015);
    }

    if (this.state === 'gift') {
      // invita a tocarlo: un saltito cada 2 s
      const hop = Math.max(0, Math.sin(t * Math.PI)) ** 8;
      this.gift.position.y = hop * 0.18;
      this.gift.rotation.z = Math.sin(t * 6) * 0.04 * hop;
    }

    for (let i = this.hearts.length - 1; i >= 0; i--) {
      const h = this.hearts[i];
      h.vel.y -= 1.2 * dt;
      h.mesh.position.addScaledVector(h.vel, dt);
      h.mesh.quaternion.copy(this.camera.quaternion);
      h.mesh.rotateZ(Math.sin(t * 2 + h.spin) * 0.4);
      const m = h.mesh.material as THREE.MeshBasicMaterial;
      m.opacity = Math.max(0, m.opacity - dt * 0.22);
      if (m.opacity === 0) {
        this.scene.remove(h.mesh);
        m.dispose();
        this.hearts.splice(i, 1);
      }
    }

    this.confetti.update(dt);
  }

  resize(width: number, height: number) {
    const aspect = width / height;
    this.camera.aspect = aspect;
    // en vertical alejamos la cámara para que el pastel quepa completo
    // la distancia sale del FOV horizontal: el plato (radio 1.75 + margen) siempre cabe a lo ancho
    const halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * Math.min(aspect, 1.6);
    // encuadre del conjunto: figuritas (x≈-3.4) + plato (x≈1.75), centrado en x≈-0.55
    this.distance = Math.max(7.2, 3.0 / halfH);
    // con el regalo (x≈2.85) el conjunto va de -3.4 a 2.85: centro ≈ -0.25
    this.giftDistance = Math.max(7.6, 3.25 / halfH);
    // reencuadrar también con el regalo en escena: si el celular rota, nada queda cortado
    gsap.killTweensOf(this.camera.position);
    const d = this.state === 'lit' || this.state === 'out' ? this.distance : this.giftDistance;
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.camera.position.copy(this.controls.target).addScaledVector(dir, d);
    this.camera.updateProjectionMatrix();
    this.menu.layout(aspect);
  }
}
