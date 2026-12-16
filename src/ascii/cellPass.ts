import * as THREE from 'three';
import type { AsciiUniforms } from './asciiMaterial';

/**
 * Pase de ANÁLISIS por celda (una celda = un píxel de esta textura).
 *
 * Para cada celda muestrea una grilla 5×5 de la fuente y, en cada punto, el gradiente
 * Sobel de la luminancia. Las orientaciones se votan en un histograma de 4 bins pesado
 * por magnitud: la dirección ganadora es la del trazo. Es lo que hace legible el line art
 * en ASCII (glifos | / - \ que siguen la línea) y es estable en curvas y cruces, donde
 * unas pocas muestras sueltas "adivinan" y producen zigzag.
 *
 * Salida (RGBA8):  r = fracción de tinta oscura · g = 1 si hay dirección clara · b = bin / 3 · a = fuerza del borde
 */
const fragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D tSource;
  uniform vec2  uResolution;
  uniform float uCell;
  uniform vec4  uBox;
  uniform float uInset;
  uniform vec3  uRealBg;
  uniform sampler2D tOverlay;
  uniform vec4  uOverlayBox;
  uniform float uOverlayOn;

  const float PI = 3.14159265;
  const vec3 W = vec3(0.2126, 0.7152, 0.0722);

  float L(vec2 uv) {
    vec2 suv = (uv - uBox.xy) / uBox.zw;
    float inside = step(0.0, suv.x) * step(0.0, suv.y) * step(suv.x, 1.0) * step(suv.y, 1.0);
    suv = uInset + clamp(suv, 0.0, 1.0) * (1.0 - 2.0 * uInset);
    vec4 s = texture2D(tSource, suv);
    vec3 c = mix(uRealBg, s.rgb, inside * s.a);
    // el título también se analiza: sus contornos salen con trazos como el resto del dibujo
    vec2 ouv = (uv - uOverlayBox.xy) / uOverlayBox.zw;
    float oin = step(0.0, ouv.y) * step(ouv.y, 1.0) * uOverlayOn;
    vec4 o = texture2D(tOverlay, clamp(ouv, 0.0, 1.0));
    c = mix(c, o.rgb, o.a * oin);
    return pow(clamp(dot(c, W), 0.0, 1.0), 1.0 / 2.2);
  }

  void main() {
    vec2 cellId = floor(gl_FragCoord.xy);
    vec2 px = 1.0 / uResolution;              // un píxel de pantalla, en uv
    vec2 o = px * max(1.0, uCell / 8.0);      // radio del Sobel

    vec4 hist = vec4(0.0);
    float dark = 0.0;
    const int N = 5;
    for (int j = 0; j < N; j++) {
      for (int i = 0; i < N; i++) {
        vec2 p = (cellId + (vec2(float(i), float(j)) + 0.5) / float(N)) * uCell * px;
        float tl = L(p + vec2(-o.x,  o.y)), t = L(p + vec2(0.0,  o.y)), tr = L(p + vec2( o.x,  o.y));
        float l  = L(p + vec2(-o.x, 0.0)),  c = L(p),                   r  = L(p + vec2( o.x, 0.0));
        float bl = L(p + vec2(-o.x, -o.y)), b = L(p + vec2(0.0, -o.y)), br = L(p + vec2( o.x, -o.y));
        float gx = (tr + 2.0 * r + br) - (tl + 2.0 * l + bl);
        float gy = (tl + 2.0 * t + tr) - (bl + 2.0 * b + br);
        float mag = length(vec2(gx, gy));
        dark += step(c, 0.42);
        if (mag > 0.35) {
          float a = mod(atan(gy, gx) + PI, PI);                 // orientación 0..π
          float bin = mod(floor(a / (PI / 4.0) + 0.5), 4.0);
          hist += mag * vec4(equal(vec4(bin), vec4(0.0, 1.0, 2.0, 3.0)));
        }
      }
    }

    float total = hist.x + hist.y + hist.z + hist.w;
    float best = max(max(hist.x, hist.y), max(hist.z, hist.w));
    float bin = best == hist.x ? 0.0 : (best == hist.y ? 1.0 : (best == hist.z ? 2.0 : 3.0));
    float directional = step(0.45, best / max(total, 1e-4)) * step(1.5, total);

    // a = fuerza del borde: en modo densidad, las siluetas del 3D se trazan con glifos de trazo.
    // (OJO: nunca terminar una línea de GLSL con barra invertida dentro de un template literal:
    //  JS la toma como continuación de línea y se "come" la línea siguiente)
    gl_FragColor = vec4(dark / float(N * N), directional, bin / 3.0, clamp(total / 6.0, 0.0, 1.0));  }
`;

export class CellPass {
  readonly target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: false,
    generateMipmaps: false,
  });
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(u: AsciiUniforms) {
    // comparte los MISMOS objetos uniform: lo que cambie el Stage lo ven ambos pases
    const material = new THREE.ShaderMaterial({
      uniforms: {
        tSource: u.tSource,
        uResolution: u.uResolution,
        uCell: u.uCell,
        uBox: u.uBox,
        uInset: u.uInset,
        uRealBg: u.uRealBg,
        tOverlay: u.tOverlay,
        uOverlayBox: u.uOverlayBox,
        uOverlayOn: u.uOverlayOn,
      },
      vertexShader: 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }',
      fragmentShader,
      depthTest: false,
      depthWrite: false,
    });
    this.scene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material));
  }

  setGrid(cols: number, rows: number) {
    this.target.setSize(cols, rows);
  }

  render(renderer: THREE.WebGLRenderer) {
    renderer.setRenderTarget(this.target);
    renderer.render(this.scene, this.camera);
    renderer.setRenderTarget(null);
  }
}
