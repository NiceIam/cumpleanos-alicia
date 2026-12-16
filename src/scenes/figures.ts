import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toon, withOutline } from './toon';

/** Nombres en el orden de los archivos figura1..figura4. */
export const FIGURE_NAMES = ['Usagi', 'Chiikawa', 'Momonga', 'Hachiware'];

/**
 * Los colores de filamento están pensados para plástico real; con la luz "cel" se lavan
 * (el amarillo crema de Usagi se veía blanco). Se les sube la saturación; blanco y negro intactos.
 */
function figureColor(hex: string) {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  if (hsl.s < 0.08 || hsl.l > 0.97 || hsl.l < 0.12) return hex;
  c.setHSL(hsl.h, Math.min(1, hsl.s * 1.35), hsl.l * 0.92);
  return `#${c.getHexString()}`;
}

/**
 * Carga los GLB (convertidos desde los 3MF de impresión) UNA sola vez y los devuelve como
 * modelos listos: material toon + contorno café por cada color, alto = 1, apoyados en y = 0.
 * Para usarlos en varias escenas se clonan (`model.clone()` comparte geometría y materiales).
 */
export async function loadFigureModels(urls: string[]): Promise<THREE.Group[]> {
  const loader = new GLTFLoader();
  const results = await Promise.allSettled(urls.map((u) => loader.loadAsync(u)));
  const models: THREE.Group[] = [];
  results.forEach((r, i) => {
    if (r.status !== 'fulfilled') {
      console.warn('No se pudo cargar la figura', urls[i], r.reason);
      return;
    }
    const model = new THREE.Group();
    model.name = FIGURE_NAMES[i] ?? `Figura ${i + 1}`;
    r.value.scene.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const src = o.material as THREE.MeshStandardMaterial;
      // el conversor escribe el color del filamento en el nombre del material
      const color = /^#[0-9a-f]{6}/i.test(src.name) ? src.name.slice(0, 7) : `#${src.color.getHexString()}`;
      o.geometry.computeVertexNormals();
      model.add(withOutline(new THREE.Mesh(o.geometry, toon(figureColor(color))), 0.012));
    });
    models.push(model);
  });
  return models;
}
