import type { AsciiUniforms } from './asciiMaterial';

/**
 * Temas del ASCII.
 *  - paper   : fiel a la ilustración. Fondo crema, trazo café, rellenos con su color real.
 *  - night   : estilo terminal. Fondo oscuro, trazo claro, colores saturados que brillan.
 *  - density : "3D hecho de caracteres". Fondo negro; cada glifo es cuánta luz recibe la superficie
 *              (rampa ' .,:;-=+*ox%#@', como donut.c) y las siluetas se trazan con | / - \.
 */
export const THEMES = {
  paper: {
    paper: 1,
    density: 0,
    asciiBg: '#fff8ea',
    lineInk: '#3a2418',
    rainInk: '#ef8fa8',
    saturation: 1.9,
  },
  night: {
    paper: 0,
    density: 0,
    asciiBg: '#14100d',
    lineInk: '#fff3e0',
    rainInk: '#7dffc0',
    saturation: 1.7,
  },
  density: {
    paper: 0,
    density: 1,
    asciiBg: '#060509',
    lineInk: '#ffffff',
    rainInk: '#7dffc0',
    saturation: 1.35,
  },
} as const;

export type ThemeName = keyof typeof THEMES;

export function applyTheme(u: AsciiUniforms, name: ThemeName) {
  const t = THEMES[name];
  u.uPaper.value = t.paper;
  u.uDensity.value = t.density;
  u.uAsciiBg.value.set(t.asciiBg);
  u.uLineInk.value.set(t.lineInk);
  u.uRainInk.value.set(t.rainInk);
  u.uSaturation.value = t.saturation;
  document.documentElement.dataset.theme = name;
}
