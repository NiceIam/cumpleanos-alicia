import * as THREE from 'three';
import { createGlyphAtlas, type GlyphAtlas, type GlyphStyle } from '../ascii/atlas';
import { createAsciiMaterial, type AsciiUniforms } from '../ascii/asciiMaterial';
import { CellPass } from '../ascii/cellPass';
import { CanvasTitle } from '../ui/CanvasTitle';

/** Una escena 3D que el Stage renderiza a textura antes de pasarla por el shader ASCII. */
export interface Scene3D {
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  clearColor: THREE.Color;
  update(dt: number, time: number): void;
  resize(width: number, height: number): void;
}

/** Dónde y cómo encajar una imagen dentro de la pantalla. */
export interface ImageLayout {
  maxW: number; // fracción del ancho de pantalla
  maxH: number; // fracción del alto de pantalla
  centerY: number; // centro vertical en uv (0 abajo, 1 arriba)
}

/** El layout puede depender de la orientación: se re-evalúa en cada resize. */
export type ImageLayoutInput = ImageLayout | ((portrait: boolean) => ImageLayout);

interface ImageSource {
  texture: THREE.Texture;
  aspect: number;
  layout: ImageLayoutInput;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly uniforms: AsciiUniforms;

  private readonly quadScene = new THREE.Scene();
  private readonly quadCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private readonly target: THREE.WebGLRenderTarget;
  private readonly clock = new THREE.Clock();

  private atlas: GlyphAtlas;
  private readonly cellPass: CellPass;
  /** Título tipo sticker que vive DENTRO del shader (se vuelve ASCII con todo lo demás). */
  readonly title = new CanvasTitle();
  /** Con una imagen fija el análisis por celda no cambia: se recalcula solo si algo cambió. */
  private cellsDirty = true;
  private scene3D: Scene3D | null = null;
  private image: ImageSource | null = null;
  private readonly frameHooks = new Set<(dt: number, t: number) => void>();

  private pointerTarget = new THREE.Vector2(-9999, -9999);
  private width = 1;
  private height = 1;
  private dpr = 1;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;

    this.target = new THREE.WebGLRenderTarget(1, 1, { samples: 4 });

    this.atlas = createGlyphAtlas(10);
    const { material, uniforms } = createAsciiMaterial(this.atlas);
    this.uniforms = uniforms;
    this.quadScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
    this.cellPass = new CellPass(uniforms);
    uniforms.tCells.value = this.cellPass.target.texture;
    uniforms.tOverlay.value = this.title.texture;

    this.bindPointer();
    window.addEventListener('resize', () => this.resize());
    this.resize();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  /** Multiplicador del tamaño de celda por escena (el modo densidad usa caracteres más grandes). */
  private cellScale = 1;

  /** Tamaño de celda en px CSS: celdas más finas = más detalle del dibujo. */
  get cellCss(): number {
    return THREE.MathUtils.clamp(Math.min(this.width, this.height) / 125, 6, 8) * this.cellScale;
  }

  private glyphStyle: GlyphStyle = { scale: 0.95, weight: 700 };

  /** Tamaño de celda y estilo de glifo por escena. */
  setGlyphs(cellScale: number, style: GlyphStyle) {
    this.cellScale = cellScale;
    this.glyphStyle = style;
    this.resize();
  }

  showImage(texture: THREE.Texture, layout: ImageLayoutInput) {
    const img = texture.image as { width: number; height: number };
    this.image = { texture, aspect: img.width / img.height, layout };
    this.scene3D = null;
    this.uniforms.tSource.value = texture;
    this.uniforms.uInset.value = 0.015; // las imágenes de internet suelen traer bordes sucios
    this.layoutImage();
    this.cellsDirty = true;
  }

  showScene(scene3D: Scene3D) {
    this.scene3D = scene3D;
    this.image = null;
    this.uniforms.tSource.value = this.target.texture;
    this.uniforms.uBox.value.set(0, 0, 1, 1);
    this.uniforms.uInset.value = 0;
    scene3D.resize(this.width, this.height);
  }

  /** Detiene el render WebGL (mientras corre el juego 2D no hace falta gastar GPU). */
  pause() {
    this.renderer.setAnimationLoop(null);
  }

  resume() {
    this.clock.getDelta();
    this.renderer.setAnimationLoop(() => this.frame());
  }

  onFrame(hook: (dt: number, t: number) => void) {
    this.frameHooks.add(hook);
    return () => this.frameHooks.delete(hook);
  }

  /** Pone el centro de la onda de revelado en un punto de pantalla (px CSS). */
  setRevealOriginCss(x: number, y: number) {
    this.uniforms.uRevealOrigin.value.set(x / this.width, 1 - y / this.height);
  }

  private bindPointer() {
    const move = (e: PointerEvent) => {
      this.pointerTarget.set(e.clientX * this.dpr, (this.height - e.clientY) * this.dpr);
      // en touch el lente sigue al dedo sin interpolar: se siente más directo
      if (e.pointerType !== 'mouse') this.uniforms.uPointer.value.copy(this.pointerTarget);
    };
    window.addEventListener('pointermove', move, { passive: true });
    window.addEventListener('pointerdown', move, { passive: true });
  }

  private layoutImage() {
    if (!this.image) return;
    const { aspect } = this.image;
    const screenAspect = this.width / this.height;
    const layout = typeof this.image.layout === 'function' ? this.image.layout(screenAspect < 1) : this.image.layout;
    // ancho y alto de la imagen en fracciones de pantalla, respetando su proporción
    let w = layout.maxW;
    let h = (w * screenAspect) / aspect;
    if (h > layout.maxH) {
      h = layout.maxH;
      w = (h * aspect) / screenAspect;
    }
    this.uniforms.uBox.value.set(0.5 - w / 2, layout.centerY - h / 2, w, h);
  }

  private resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.dpr = Math.min(window.devicePixelRatio || 1, 1.75);

    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(this.width, this.height, false);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;

    const bw = Math.floor(this.width * this.dpr);
    const bh = Math.floor(this.height * this.dpr);
    this.target.setSize(bw, bh);
    this.uniforms.uResolution.value.set(bw, bh);

    // el atlas se dibuja al tamaño exacto de la celda: un píxel del glifo = un píxel de pantalla
    const cellPx = Math.round(this.cellCss * this.dpr);
    if (cellPx !== this.atlas.cellPx || this.glyphStyle !== this.atlas.style) {
      this.atlas.texture.dispose();
      this.atlas = createGlyphAtlas(cellPx, this.glyphStyle);
      this.uniforms.tAtlas.value = this.atlas.texture;
    }
    this.uniforms.uCell.value = this.atlas.cellPx;
    const cols = Math.ceil(bw / this.atlas.cellPx);
    const rows = Math.ceil(bh / this.atlas.cellPx);
    this.cellPass.setGrid(cols, rows);
    this.uniforms.uGrid.value.set(cols, rows);
    this.cellsDirty = true;
    this.uniforms.uLensRadius.value = Math.min(this.width, this.height) * 0.22 * this.dpr;

    this.layoutImage();
    this.scene3D?.resize(this.width, this.height);
  }

  private frame() {
    const dt = Math.min(this.clock.getDelta(), 1 / 20);
    const t = this.clock.elapsedTime;
    this.uniforms.uTime.value = t;

    // el lente persigue al mouse con suavidad
    this.uniforms.uPointer.value.lerp(this.pointerTarget, 1 - Math.pow(0.0001, dt));

    for (const hook of this.frameHooks) hook(dt, t);

    // el título se anima (rebote continuo): se redibuja y obliga a re-analizar las celdas
    const titleOn = this.title.draw(t);
    this.uniforms.uOverlayOn.value = titleOn ? 1 : 0;
    this.uniforms.tOverlay.value = this.title.texture; // puede haberse recreado al cambiar de tamaño
    if (titleOn) {
      this.uniforms.uOverlayBox.value.set(...this.title.box);
      this.cellsDirty = true;
    }

    if (this.scene3D) {
      this.scene3D.update(dt, t);
      this.renderer.setRenderTarget(this.target);
      this.renderer.setClearColor(this.scene3D.clearColor, 1);
      this.renderer.clear();
      this.renderer.render(this.scene3D.scene, this.scene3D.camera);
      this.renderer.setRenderTarget(null);
    }
    if (this.scene3D || this.cellsDirty) {
      this.cellPass.render(this.renderer);
      this.cellsDirty = false;
    }
    this.renderer.render(this.quadScene, this.quadCamera);
  }
}
