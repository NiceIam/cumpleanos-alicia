import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { FontLoader } from 'three/examples/jsm/loaders/FontLoader.js';
import { TextGeometry } from 'three/examples/jsm/geometries/TextGeometry.js';
import fontData from 'three/examples/fonts/helvetiker_bold.typeface.json';
import gsap from 'gsap';
import type { Scene3D } from '../engine/Stage';

/**
 * PROTOTIPO — "3D hecho de caracteres".
 *
 * Pensada para verse en el tema `density`: fondo negro, y cada carácter es cuánta luz
 * recibe la superficie en ese punto. Por eso la escena se diseña con LUZ, no con colores
 * planos: tres luces de color orbitando hacen que el sombreado (y los caracteres) se muevan.
 */
export class AsciiShowcase implements Scene3D {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  readonly clearColor = new THREE.Color('#000000');
  readonly controls: OrbitControls;

  private readonly title = new THREE.Group();
  private readonly rings: THREE.Mesh[] = [];
  private readonly orbiters: { light: THREE.PointLight; r: number; speed: number; phase: number; tilt: number }[] = [];
  private readonly balloons: { mesh: THREE.Mesh; base: THREE.Vector3; seed: number }[] = [];
  private readonly confetti: THREE.InstancedMesh;
  private readonly confettiState: { p: THREE.Vector3; v: THREE.Vector3; r: THREE.Euler; s: THREE.Vector3 }[] = [];
  private readonly sparks: THREE.InstancedMesh;
  private readonly sparkState: { p: THREE.Vector3; v: THREE.Vector3; life: number }[] = [];
  private readonly flash = new THREE.PointLight('#ffffff', 0, 14, 1.5);
  private readonly dummy = new THREE.Object3D();
  private distance = 10;

  constructor(dom: HTMLElement, name: string, private readonly onBurst?: () => void) {
    this.camera.position.set(0, 0.8, this.distance);
    this.controls = new OrbitControls(this.camera, dom);
    this.controls.enableDamping = true;
    this.controls.enablePan = false;
    this.controls.enableZoom = false;
    this.controls.rotateSpeed = 0.5;
    this.controls.target.set(0, 0.2, 0);

    this.buildLights();
    this.buildTitle(name);
    this.buildRings();
    this.buildBalloons();
    this.confetti = this.buildConfetti();
    this.sparks = this.buildSparks();
    this.bindTap(dom);
  }

  private buildLights() {
    this.scene.add(new THREE.AmbientLight('#ffffff', 0.12));
    const key = new THREE.DirectionalLight('#ffffff', 2.2);
    key.position.set(2, 4, 6);
    this.scene.add(key);
    const colors = ['#ff4f9a', '#3fd0ff', '#ffc23d'];
    colors.forEach((c, i) => {
      const light = new THREE.PointLight(c, 60, 16, 1.6);
      this.scene.add(light);
      this.orbiters.push({ light, r: 4.2 + i * 0.6, speed: 0.55 + i * 0.18, phase: (i / 3) * Math.PI * 2, tilt: 0.6 - i * 0.5 });
    });
    this.flash.position.set(0, 0.3, 2.5);
    this.scene.add(this.flash);
  }

  private buildTitle(name: string) {
    const font = new FontLoader().parse(fontData as never);
    const geo = new TextGeometry(name.toUpperCase(), {
      font,
      size: 1.15,
      depth: 0.5,
      curveSegments: 10,
      bevelEnabled: true,
      bevelThickness: 0.07,
      bevelSize: 0.045,
      bevelSegments: 4,
    });
    geo.center();
    geo.computeVertexNormals();
    // material medio (no blanco): así la luz recorre TODA la rampa de caracteres, no solo '@'
    const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#b89aa8', roughness: 0.45, metalness: 0.1 }));
    this.title.add(mesh);
    this.scene.add(this.title);
  }

  /** Anillos tipo giroscopio: en ASCII se ven como órbitas de caracteres que se cruzan. */
  private buildRings() {
    const specs: [number, number, string][] = [
      [3.7, 0.07, '#ffd56b'],
      [4.1, 0.05, '#ff8fc0'],
      [4.5, 0.04, '#8fe3ff'],
    ];
    for (const [r, tube, color] of specs) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(r, tube, 16, 160),
        new THREE.MeshStandardMaterial({ color, roughness: 0.25, metalness: 0.4, emissive: color, emissiveIntensity: 0.25 }),
      );
      this.rings.push(ring);
      this.scene.add(ring);
    }
  }

  private buildBalloons() {
    const colors = ['#ff7fb0', '#7fd8ff', '#ffd36b', '#b49bff', '#7fffc0', '#ff9f7f'];
    for (let i = 0; i < 9; i++) {
      const mesh = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 32, 24),
        new THREE.MeshStandardMaterial({ color: colors[i % colors.length], roughness: 0.25, metalness: 0.05 }),
      );
      mesh.scale.set(1, 1.18, 1);
      const a = (i / 9) * Math.PI * 2;
      const base = new THREE.Vector3(Math.cos(a) * (5.5 + (i % 3)), -1.5 + ((i * 1.7) % 4), Math.sin(a) * 3 - 3.5);
      mesh.position.copy(base);
      this.scene.add(mesh);
      this.balloons.push({ mesh, base, seed: i * 1.37 });
    }
  }

  /** Confeti 3D cayendo sin fin: en ASCII se vuelve una lluvia de caracteres que destellan al girar. */
  private buildConfetti() {
    const n = 260;
    const mesh = new THREE.InstancedMesh(
      new THREE.PlaneGeometry(0.12, 0.2),
      new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: 0.4, metalness: 0.3 }),
      n,
    );
    const palette = ['#ff7fb0', '#7fd8ff', '#ffd36b', '#b49bff', '#7fffc0', '#ffffff'].map((c) => new THREE.Color(c));
    for (let i = 0; i < n; i++) {
      mesh.setColorAt(i, palette[i % palette.length]);
      this.confettiState.push({
        p: new THREE.Vector3((Math.random() - 0.5) * 16, Math.random() * 12 - 6, (Math.random() - 0.5) * 10 - 1),
        v: new THREE.Vector3((Math.random() - 0.5) * 0.3, -0.5 - Math.random() * 0.8, 0),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        s: new THREE.Vector3(Math.random() * 3, Math.random() * 3, Math.random() * 3),
      });
    }
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private buildSparks() {
    const n = 220;
    const mesh = new THREE.InstancedMesh(
      new THREE.IcosahedronGeometry(0.035, 0),
      new THREE.MeshBasicMaterial({ color: '#ffffff' }),
      n,
    );
    const palette = ['#ff8fc0', '#ffe08a', '#8fe3ff', '#c9b3ff', '#ffffff'].map((c) => new THREE.Color(c));
    for (let i = 0; i < n; i++) {
      mesh.setColorAt(i, palette[i % palette.length]);
      this.sparkState.push({ p: new THREE.Vector3(), v: new THREE.Vector3(), life: 0 });
    }
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    return mesh;
  }

  private bindTap(dom: HTMLElement) {
    let x = 0;
    let y = 0;
    let t = 0;
    dom.addEventListener('pointerdown', (e) => ((x = e.clientX), (y = e.clientY), (t = performance.now())));
    dom.addEventListener('pointerup', (e) => {
      if (Math.hypot(e.clientX - x, e.clientY - y) < 8 && performance.now() - t < 400) this.burst();
    });
  }

  /** Estallido: chispas 3D en esfera + destello de luz que "enciende" todos los caracteres. */
  burst() {
    for (const s of this.sparkState) {
      const dir = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize();
      s.p.set(0, 0.2, 0.6);
      s.v.copy(dir).multiplyScalar(4 + Math.random() * 5);
      s.life = 1.4 + Math.random() * 0.8;
    }
    gsap.fromTo(this.flash, { intensity: 260 }, { intensity: 0, duration: 1.2, ease: 'power2.out' });
    gsap.fromTo(this.title.scale, { x: 1.18, y: 1.18, z: 1.18 }, { x: 1, y: 1, z: 1, duration: 0.9, ease: 'elastic.out(1, 0.4)' });
    this.onBurst?.();
  }

  update(dt: number, t: number) {
    this.controls.update(dt);

    this.title.rotation.y = Math.sin(t * 0.55) * 0.45;
    this.title.rotation.x = Math.sin(t * 0.37) * 0.12;
    this.title.position.y = 0.2 + Math.sin(t * 0.9) * 0.12;

    this.rings.forEach((r, i) => {
      r.rotation.x = t * (0.3 + i * 0.13) + i;
      r.rotation.y = t * (0.21 - i * 0.09) + i * 2;
    });

    for (const o of this.orbiters) {
      const a = t * o.speed + o.phase;
      o.light.position.set(Math.cos(a) * o.r, Math.sin(a * 1.3) * 1.6 + o.tilt, Math.sin(a) * o.r * 0.7 + 1.5);
    }

    for (const b of this.balloons) {
      b.mesh.position.y = b.base.y + Math.sin(t * 0.8 + b.seed) * 0.35;
      b.mesh.rotation.z = Math.sin(t * 0.6 + b.seed) * 0.15;
    }

    this.confettiState.forEach((c, i) => {
      c.p.addScaledVector(c.v, dt);
      c.p.x += Math.sin(t * 1.5 + i) * dt * 0.3;
      if (c.p.y < -6) c.p.y = 6;
      c.r.x += c.s.x * dt;
      c.r.y += c.s.y * dt;
      c.r.z += c.s.z * dt;
      this.dummy.position.copy(c.p);
      this.dummy.rotation.copy(c.r);
      this.dummy.scale.setScalar(1);
      this.dummy.updateMatrix();
      this.confetti.setMatrixAt(i, this.dummy.matrix);
    });
    this.confetti.instanceMatrix.needsUpdate = true;

    this.sparkState.forEach((s, i) => {
      if (s.life > 0) {
        s.life -= dt;
        s.v.multiplyScalar(1 - 1.4 * dt);
        s.v.y -= 2.5 * dt;
        s.p.addScaledVector(s.v, dt);
      }
      this.dummy.position.copy(s.p);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.setScalar(s.life > 0 ? Math.min(1, s.life) : 0.0001);
      this.dummy.updateMatrix();
      this.sparks.setMatrixAt(i, this.dummy.matrix);
    });
    this.sparks.instanceMatrix.needsUpdate = true;
  }

  resize(width: number, height: number) {
    const aspect = width / height;
    this.camera.aspect = aspect;
    // el NOMBRE (~6.5 unidades de ancho) llena casi todo el ancho; los anillos pueden salirse del cuadro
    const halfW = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * aspect;
    this.distance = Math.max(9, 3.7 / halfW);
    const dir = this.camera.position.clone().sub(this.controls.target).normalize();
    this.camera.position.copy(this.controls.target).addScaledVector(dir, this.distance);
    this.camera.updateProjectionMatrix();
  }
}
