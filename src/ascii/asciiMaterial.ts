import * as THREE from 'three';
import type { GlyphAtlas } from './atlas';

/**
 * Post-proceso ASCII de pantalla completa.
 *
 * Una sola pasada de shader hace TODO el lenguaje visual del regalo:
 *  - uAssemble : lluvia de caracteres que arma la imagen (0 → vacío, 1 → armada)
 *  - uReveal   : onda circular que convierte ASCII en el color real (0 → ASCII, 1 → real)
 *  - uLens     : "linterna" alrededor del dedo que invierte el estado (ASCII ↔ real)
 *  - uKey      : color de fondo de la fuente que se trata como vacío
 *  - uPaper    : tema. 1 = papel (fondo claro, trazo oscuro), 0 = noche (fondo oscuro, trazo claro)
 *
 * El trazo de las ilustraciones se dibuja con glifos direccionales (- / | \) que siguen
 * la línea; los rellenos usan glifos livianos con su color real saturado.
 */
const vertexShader = /* glsl */ `
  void main() {
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  precision highp float;

  uniform sampler2D tSource;
  uniform sampler2D tAtlas;
  uniform sampler2D tCells;    // análisis por celda (ver cellPass.ts)
  uniform vec2  uGrid;         // columnas × filas
  uniform vec2  uResolution;
  uniform float uCell;
  uniform float uRampCount;
  uniform float uStrokeStart;
  uniform float uGlyphTotal;
  uniform vec4  uBox;          // dónde se dibuja la fuente en pantalla (uv): x, y, w, h
  uniform float uTime;
  uniform float uAssemble;
  uniform float uReveal;
  uniform vec2  uRevealOrigin;
  uniform vec2  uPointer;      // px del drawing buffer
  uniform float uLensRadius;   // px del drawing buffer
  uniform float uLens;
  uniform vec3  uAsciiBg;
  uniform vec3  uRealBg;
  uniform vec3  uKey;
  uniform float uKeyTol;
  uniform float uInset;        // recorte de bordes de la imagen (artefactos de captura)
  uniform vec3  uLineInk;      // color del trazo en modo ASCII
  uniform vec3  uRainInk;      // color de la lluvia de caracteres
  uniform float uPaper;        // 1 = tema papel, 0 = tema noche
  uniform float uSaturation;   // refuerzo de color de los rellenos
  uniform float uDensity;      // 1 = modo densidad (3D hecho de caracteres), 0 = modo line art
  uniform sampler2D tOverlay;  // título dibujado en canvas 2D
  uniform vec4  uOverlayBox;   // franja de pantalla que ocupa (uv)
  uniform float uOverlayOn;

  const vec3 W = vec3(0.2126, 0.7152, 0.0722);

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  vec3 sampleSource(vec2 uv) {
    vec2 suv = (uv - uBox.xy) / uBox.zw;
    float inside = step(0.0, suv.x) * step(0.0, suv.y) * step(suv.x, 1.0) * step(suv.y, 1.0);
    suv = uInset + clamp(suv, 0.0, 1.0) * (1.0 - 2.0 * uInset);
    vec4 s = texture2D(tSource, suv);
    vec3 c = mix(uRealBg, s.rgb, inside * s.a);
    // capa del título (canvas 2D) en espacio de pantalla: así también se vuelve ASCII
    vec2 ouv = (uv - uOverlayBox.xy) / uOverlayBox.zw;
    float oin = step(0.0, ouv.y) * step(ouv.y, 1.0) * uOverlayOn;
    vec4 o = texture2D(tOverlay, clamp(ouv, 0.0, 1.0));
    return mix(c, o.rgb, o.a * oin);
  }

  // luminancia perceptual (la textura viene en lineal)
  float lumOf(vec3 c) { return pow(clamp(dot(c, W), 0.0, 1.0), 1.0 / 2.2); }

  vec3 saturate3(vec3 c, float s) {
    float l = dot(c, W);
    return clamp(mix(vec3(l), c, s), 0.0, 1.0);
  }

  void main() {
    vec2 frag     = gl_FragCoord.xy;
    vec2 cellId   = floor(frag / uCell);
    vec2 cellUv   = fract(frag / uCell);
    vec2 centerPx = (cellId + 0.5) * uCell;
    vec2 uvCell   = centerPx / uResolution;
    vec2 uv       = frag / uResolution;

    vec3 cellColor = sampleSource(uvCell);
    vec3 realColor = sampleSource(uv);
    float lum = lumOf(cellColor);

    // ── trazo: lo decide el pase de análisis (Sobel + histograma por celda) ──
    vec4 cell = texture2D(tCells, (cellId + 0.5) / uGrid);
    float darkFrac = cell.r;
    float isLine = step(0.07, darkFrac);
    float directional = step(0.5, cell.g) * (1.0 - step(0.45, darkFrac));   // manchas sólidas: sin dirección
    float bin = floor(cell.b * 3.0 + 0.5);
    // gradiente → glifo perpendicular:  0 → '|'   1 → '\'   2 → '-'   3 → '/'
    float strokeDir = bin < 0.5 ? 2.0 : (bin < 1.5 ? 3.0 : (bin < 2.5 ? 0.0 : 1.0));
    float solidIdx = uRampCount - 1.0 - floor(hash(cellId * 2.1) * 2.0);   // '@' o '#'
    float cornerIdx = 7.0;                                                  // '+' en esquinas y cruces
    float lineIdx = mix(mix(cornerIdx, solidIdx, step(0.45, darkFrac)), uStrokeStart + strokeDir, directional);

    // ── modo densidad (3D hecho de caracteres): el trazo son las SILUETAS, no la tinta oscura ──
    float edgeLine = step(0.3, cell.a) * step(0.5, cell.g);
    isLine = mix(isLine, edgeLine, uDensity);
    lineIdx = mix(lineIdx, uStrokeStart + strokeDir, uDensity);

    // ── relleno ──
    // noche: más luz → glifo más denso. papel: más tinta/color → glifo más denso (blanco = papel)
    // densidad: la rampa completa ' .,:;-=+*ox%#@' según cuánta luz recibe la superficie (como donut.c)
    float sat = max(max(cellColor.r, cellColor.g), cellColor.b) - min(min(cellColor.r, cellColor.g), cellColor.b);
    float nightD = clamp((lum - 0.42) / 0.58, 0.0, 1.0);
    float paperD = clamp((1.0 - lum) * 1.5 + sat * 1.6, 0.0, 1.0);
    float fillIdx = floor(mix(mix(3.0, 8.5, nightD), mix(0.0, 9.5, paperD), uPaper));
    fillIdx = mix(fillIdx, floor(clamp(pow(lum, 1.2), 0.0, 0.999) * uRampCount), uDensity);
    float idx = mix(fillIdx, lineIdx, isLine);

    // el fondo "clave" se vuelve puntitos tenues: solo los personajes quedan en caracteres
    float keyed = (1.0 - smoothstep(uKeyTol, uKeyTol + 0.06, distance(cellColor, uKey))) * (1.0 - isLine);
    float dotty = step(0.84, hash(cellId * 1.31));
    idx = mix(idx, dotty, keyed);

    // ── lluvia que arma la imagen: de arriba hacia abajo, con ruido ──
    float rnd     = hash(cellId);
    float rows    = uResolution.y / uCell;
    float fromTop = 1.0 - cellId.y / rows;
    float start   = fromTop * 0.62 + rnd * 0.3;
    float t       = (uAssemble * 1.15 - start) / 0.12;
    float visible = step(0.0, t);
    float settled = step(1.0, t);
    float flicker = floor(hash(cellId + floor(uTime * 16.0)) * uGlyphTotal);
    float glyph   = mix(flicker, idx, settled);

    // ── color de tinta ──
    vec3 fillInk = saturate3(cellColor, uSaturation);
    fillInk = mix(fillInk * 1.08, fillInk * 0.78, uPaper);   // en papel, un poco más oscuro para contrastar
    fillInk = mix(fillInk, fillInk * 1.3 + 0.03, uDensity);  // en densidad, el color brilla sobre negro
    vec3 edgeInk = saturate3(cellColor, uSaturation) * 1.7 + 0.12;
    vec3 ink = mix(fillInk, mix(uLineInk, edgeInk, uDensity), isLine);
    vec3 dotInk = mix(uRealBg * 0.4, uRealBg * 0.72, uPaper);
    ink = mix(ink, dotInk, keyed);
    ink = mix(uRainInk, ink, settled);

    vec2 atlasUv = vec2((glyph + cellUv.x) / uGlyphTotal, cellUv.y);
    float mask = texture2D(tAtlas, atlasUv).r * visible;
    vec3 ascii = mix(uAsciiBg, ink, mask);

    // ── onda de revelado ──
    float aspect = uResolution.x / uResolution.y;
    float dist   = length((uvCell - uRevealOrigin) * vec2(aspect, 1.0)) + hash(cellId * 0.37) * 0.06;
    float radius = uReveal * (1.25 + aspect * 0.5);
    float edge   = 0.09;
    float realAmt = 1.0 - smoothstep(radius - edge, radius, dist);
    float ring = smoothstep(edge, 0.0, abs(dist - radius + edge * 0.5))
               * step(0.001, uReveal) * step(uReveal, 0.999);

    // ── linterna del dedo ──
    float lensD = length(centerPx - uPointer);
    float lens  = (1.0 - smoothstep(uLensRadius * 0.75, uLensRadius, lensD)) * uLens;
    realAmt = mix(realAmt, 1.0 - realAmt, lens);

    // conmutación por celda: el mosaico se ve nítido, como pixel art
    realAmt = step(0.5, realAmt);

    vec3 col = mix(ascii, realColor, realAmt);
    col = mix(col, uRainInk, ring * (1.0 - realAmt) * 0.35);

    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

export type AsciiUniforms = {
  tSource: THREE.IUniform<THREE.Texture | null>;
  tAtlas: THREE.IUniform<THREE.Texture>;
  tCells: THREE.IUniform<THREE.Texture | null>;
  uGrid: THREE.IUniform<THREE.Vector2>;
  uResolution: THREE.IUniform<THREE.Vector2>;
  uCell: THREE.IUniform<number>;
  uRampCount: THREE.IUniform<number>;
  uStrokeStart: THREE.IUniform<number>;
  uGlyphTotal: THREE.IUniform<number>;
  uBox: THREE.IUniform<THREE.Vector4>;
  uTime: THREE.IUniform<number>;
  uAssemble: THREE.IUniform<number>;
  uReveal: THREE.IUniform<number>;
  uRevealOrigin: THREE.IUniform<THREE.Vector2>;
  uPointer: THREE.IUniform<THREE.Vector2>;
  uLensRadius: THREE.IUniform<number>;
  uLens: THREE.IUniform<number>;
  uAsciiBg: THREE.IUniform<THREE.Color>;
  uRealBg: THREE.IUniform<THREE.Color>;
  uKey: THREE.IUniform<THREE.Color>;
  uKeyTol: THREE.IUniform<number>;
  uInset: THREE.IUniform<number>;
  uLineInk: THREE.IUniform<THREE.Color>;
  uRainInk: THREE.IUniform<THREE.Color>;
  uPaper: THREE.IUniform<number>;
  uSaturation: THREE.IUniform<number>;
  uDensity: THREE.IUniform<number>;
  tOverlay: THREE.IUniform<THREE.Texture | null>;
  uOverlayBox: THREE.IUniform<THREE.Vector4>;
  uOverlayOn: THREE.IUniform<number>;
};

export function createAsciiMaterial(atlas: GlyphAtlas) {
  const uniforms: AsciiUniforms = {
    tSource: { value: null },
    tAtlas: { value: atlas.texture },
    tCells: { value: null },
    uGrid: { value: new THREE.Vector2(1, 1) },
    uResolution: { value: new THREE.Vector2(1, 1) },
    uCell: { value: atlas.cellPx },
    uRampCount: { value: atlas.rampCount },
    uStrokeStart: { value: atlas.strokeStart },
    uGlyphTotal: { value: atlas.total },
    uBox: { value: new THREE.Vector4(0, 0, 1, 1) },
    uTime: { value: 0 },
    uAssemble: { value: 0 },
    uReveal: { value: 0 },
    uRevealOrigin: { value: new THREE.Vector2(0.5, 0.5) },
    uPointer: { value: new THREE.Vector2(-9999, -9999) },
    uLensRadius: { value: 120 },
    uLens: { value: 0 },
    uAsciiBg: { value: new THREE.Color('#14100d') },
    uRealBg: { value: new THREE.Color('#fff4d6') },
    uKey: { value: new THREE.Color('#fff4d6') },
    uKeyTol: { value: 0.08 },
    uInset: { value: 0 },
    uLineInk: { value: new THREE.Color('#fff3e0') },
    uRainInk: { value: new THREE.Color('#7dffc0') },
    uPaper: { value: 0 },
    uSaturation: { value: 1.6 },
    uDensity: { value: 0 },
    tOverlay: { value: null },
    uOverlayBox: { value: new THREE.Vector4(0, 0.8, 1, 0.2) },
    uOverlayOn: { value: 0 },
  };

  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader,
    fragmentShader,
    depthTest: false,
    depthWrite: false,
  });

  return { material, uniforms };
}
