import * as THREE from 'three';
import gsap from 'gsap';
import type { Scene3D } from '../engine/Stage';
import { Confetti } from '../fx/Confetti';
import { PALETTE, sparkleGeometry } from '../scenes/toon';

/**
 * Escenario 3D de los microjuegos: cámara fija mirando el plano z = 0, misma luz y paleta
 * que el pastel. Cada microjuego pone sus cosas en `level` y se limpia al terminar.
 *
 * Coordenadas: el área visible del plano z = 0 es [-halfW, halfW] × [-halfH, halfH].
 */
export class GameScene implements Scene3D {
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  readonly clearColor = new THREE.Color(PALETTE.cream);
  readonly level = new THREE.Group();
  readonly confetti = new Confetti(400);
  halfW = 5;
  halfH = 3.6;

  private readonly raycaster = new THREE.Raycaster();
  private readonly plane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  private readonly decor: { mesh: THREE.Mesh; base: THREE.Vector3; seed: number }[] = [];
  private hooks: ((dt: number, t: number) => void)[] = [];

  constructor() {
    this.camera.position.set(0, 0, 10);
    this.camera.lookAt(0, 0, 0);
    this.scene.add(new THREE.HemisphereLight('#fff6e5', '#f2c6a8', 1.8));
    const sun = new THREE.DirectionalLight('#ffffff', 2.2);
    sun.position.set(3, 5, 8);
    this.scene.add(sun);
    this.scene.add(this.level);
    this.scene.add(this.confetti.mesh);
    this.buildDecor();
  }

  /** Destellos y cuadritos flotando al fondo, como en las ilustraciones. */
  private buildDecor() {
    const star = sparkleGeometry(0.14);
    const square = new THREE.PlaneGeometry(0.1, 0.1);
    const colors = ['#ffffff', PALETTE.butter, PALETTE.pink, PALETTE.sky, PALETTE.mint];
    for (let i = 0; i < 26; i++) {
      const mesh = new THREE.Mesh(i % 2 ? square : star, new THREE.MeshBasicMaterial({ color: colors[i % colors.length], side: THREE.DoubleSide }));
      const base = new THREE.Vector3((Math.random() - 0.5) * 14, (Math.random() - 0.5) * 8, -3 - Math.random() * 2);
      mesh.position.copy(base);
      this.scene.add(mesh);
      this.decor.push({ mesh, base, seed: Math.random() * 10 });
    }
  }

  /** Lo que el microjuego necesite animar cada frame. */
  onUpdate(fn: (dt: number, t: number) => void) {
    this.hooks.push(fn);
    return () => (this.hooks = this.hooks.filter((h) => h !== fn));
  }

  /** Borra todo lo del microjuego anterior. */
  clearLevel() {
    // matar TODAS las animaciones del nivel: las de repeat infinito (aros que palpitan,
    // pastelitos que giran) si no, siguen vivas en memoria y se acumulan partida tras partida
    this.level.traverse((o) => gsap.killTweensOf([o, o.position, o.rotation, o.scale]));
    this.level.clear();
    this.hooks = [];
  }

  /** Punto del plano z = 0 bajo el dedo (px CSS). */
  toWorld(x: number, y: number): THREE.Vector3 {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const p = new THREE.Vector3();
    this.raycaster.ray.intersectPlane(this.plane, p);
    return p;
  }

  /**
   * Proyecta un punto 3D (a cualquier profundidad) sobre el plano z = 0 tal como lo ve la cámara.
   * Sirve para comparar un toque con objetos que no están en z = 0 (p. ej. velas sobre un pastel).
   */
  onPlane(v: THREE.Vector3): THREE.Vector3 {
    const dir = v.clone().sub(this.camera.position).normalize();
    const ray = new THREE.Ray(this.camera.position.clone(), dir);
    const p = new THREE.Vector3();
    ray.intersectPlane(this.plane, p);
    return p;
  }

  /** ¿Cuál de estos objetos está bajo el dedo? Devuelve el objeto raíz (de la lista) o null. */
  pick(x: number, y: number, roots: THREE.Object3D[]): THREE.Object3D | null {
    const ndc = new THREE.Vector2((x / window.innerWidth) * 2 - 1, -(y / window.innerHeight) * 2 + 1);
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = this.raycaster.intersectObjects(roots, true)[0];
    if (!hit) return null;
    let o: THREE.Object3D | null = hit.object;
    while (o && !roots.includes(o)) o = o.parent;
    return o;
  }

  update(dt: number, t: number) {
    for (const d of this.decor) {
      d.mesh.position.y = d.base.y + Math.sin(t * 0.8 + d.seed) * 0.2;
      d.mesh.rotation.z = t * 0.3 + d.seed;
    }
    for (const h of this.hooks) h(dt, t);
    this.confetti.update(dt);
  }

  resize(width: number, height: number) {
    const aspect = width / height;
    this.camera.aspect = aspect;
    // área mínima: 8 × 7 en horizontal. En vertical (celular) 6.4 de ancho: con 8 todo quedaba
    // diminuto, pegado a los bordes y con un hueco enorme en el centro.
    const minW = aspect < 1 ? 6.4 : 8;
    const fovFor = (h: number) => THREE.MathUtils.radToDeg(2 * Math.atan(h / 2 / 10));
    this.camera.fov = Math.max(fovFor(7), fovFor(minW / aspect));
    this.camera.updateProjectionMatrix();
    this.halfH = Math.tan(THREE.MathUtils.degToRad(this.camera.fov / 2)) * 10;
    this.halfW = this.halfH * aspect;
  }
}
