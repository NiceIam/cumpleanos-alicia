import '@fontsource/fredoka/500.css';
import '@fontsource/fredoka/700.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/700.css';
import './style.css';

import * as THREE from 'three';
import gsap from 'gsap';
import { config } from './config';
import { Stage } from './engine/Stage';
import { CakeScene } from './scenes/CakeScene';
import { AsciiShowcase } from './scenes/AsciiShowcase';
import type { MenuAction } from './scenes/Menu3D';
import { loadFigureModels } from './scenes/figures';
import { Game } from './game/Game';
import { Sound } from './audio/Sound';
import { BlowDetector } from './audio/BlowDetector';
import { $, typeInto, show, hide, wait, spawnDancers } from './ui/overlay';
import { THEMES, applyTheme, type ThemeName } from './ascii/themes';

import happyUrl from './assets/happy-birthday.webp';
import cumpleUrl from './assets/cumple.webp';
import dancerUrl from './assets/dancer.gif';

/** Figuritas 3D (GLB convertidos desde los 3MF): se cargan todas las que haya en la carpeta. */
const figureUrls = Object.entries(
  import.meta.glob('./assets/figuras/*.glb', { eager: true, query: '?url', import: 'default' }),
)
  .sort(([a], [b]) => a.localeCompare(b))
  .map(([, url]) => url as string);

/**
 * Recorrido:  boot (terminal) → intro (imagen ASCII) → cake (pastel 3D) → letter (carta, cierre)
 * Debug:      ?scene=intro | cake | letter      ?blow (apaga las velas solo)
 *             ?scene=game[&level=N]  (directo al juego / a un nivel)   ?reset-juego (borra el progreso)
 *             ?theme=paper | night  (prueba el otro tema ASCII sin tocar config.ts)
 *             ?still                (la intro se queda en ASCII, para comparar)
 */
const params = new URLSearchParams(location.search);
// ?reset-juego: borra el progreso guardado de los 21 retos (para probar antes de mandarlo)
if (params.has('reset-juego')) localStorage.removeItem('cumple-alicia-juego');
const debugScene = params.get('scene');
const urlTheme = params.get('theme');
const theme: ThemeName = urlTheme && urlTheme in THEMES ? (urlTheme as ThemeName) : config.asciiTheme;

const sound = new Sound();
const blow = new BlowDetector();
const canvas = $<HTMLCanvasElement>('gl');
let stage: Stage;
let cake: CakeScene;
let textures: { happy: THREE.Texture; cumple: THREE.Texture };
let resolveAllOut: (() => void) | null = null;
let menuHandler: ((action: MenuAction) => void) | null = null;
let game: Game;
let resolveGift: (() => void) | null = null;

// ───────────────────────── utilidades de transición ─────────────────────────

const U = () => stage.uniforms;

/** La imagen se arma con lluvia de caracteres. */
const assemble = (duration = 3) =>
  gsap.fromTo(U().uAssemble, { value: 0 }, { value: 1, duration, ease: 'power1.inOut' });

/**
 * ASCII → color real, con una onda que sale de un punto.
 * Mata cualquier onda anterior: si dos tweens pelean por el mismo uniform,
 * el viejo "devuelve" el valor al terminar y una escena se salta su revelado.
 */
const reveal = (to: number, duration = 1.8, origin?: [number, number]) => {
  gsap.killTweensOf(U().uReveal);
  if (origin) stage.setRevealOriginCss(origin[0], origin[1]);
  return gsap.to(U().uReveal, { value: to, duration, ease: 'power2.inOut' });
};

/** Enciende/apaga la linterna del dedo (mismo cuidado: un solo tween vivo). */
const lens = (to: number, duration = 0.6, delay = 0) => {
  gsap.killTweensOf(U().uLens);
  return gsap.to(U().uLens, { value: to, duration, delay });
};

/** Disuelve lo que hay en pantalla de regreso a vacío (caracteres que se apagan). */
async function dissolve() {
  sound.whoosh();
  lens(0, 0.3);
  await reveal(0, 0.7);
  await gsap.to(U().uAssemble, { value: 0, duration: 0.8, ease: 'power2.in', overwrite: true });
}

/** Al cambiar de escena, el botón "A" vuelve a su estado normal. */
const resetAsciiButton = () => {
  $('ascii-btn').classList.remove('active');
  document.body.classList.remove('ascii-ui');
};

function loadTexture(url: string) {
  return new Promise<THREE.Texture>((resolve, reject) => {
    new THREE.TextureLoader().load(
      url,
      (t) => {
        t.colorSpace = THREE.SRGBColorSpace;
        t.minFilter = THREE.LinearFilter;
        t.generateMipmaps = false;
        resolve(t);
      },
      undefined,
      reject,
    );
  });
}

function keyFor(color: string | THREE.Color, tol: number) {
  U().uKey.value.set(color);
  U().uRealBg.value.set(color);
  U().uKeyTol.value = tol;
}

/**
 * Color de fondo de una imagen: mediana de los píxeles de un anillo cerca del borde.
 * La mediana ignora el confeti y los destellos; así sirve para cualquier foto nueva.
 */
function edgeColor(texture: THREE.Texture): THREE.Color {
  const s = 64;
  const inset = 3;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(texture.image as CanvasImageSource, 0, 0, s, s);
  const d = g.getImageData(0, 0, s, s).data;
  const ch: number[][] = [[], [], []];
  for (let y = inset; y < s - inset; y++) {
    for (let x = inset; x < s - inset; x++) {
      if (x !== inset && y !== inset && x !== s - inset - 1 && y !== s - inset - 1) continue;
      const i = (y * s + x) * 4;
      ch[0].push(d[i]);
      ch[1].push(d[i + 1]);
      ch[2].push(d[i + 2]);
    }
  }
  const median = (a: number[]) => a.sort((p, q) => p - q)[a.length >> 1] / 255;
  return new THREE.Color().setRGB(median(ch[0]), median(ch[1]), median(ch[2]), THREE.SRGBColorSpace);
}

// ───────────────────────── 0 · Terminal ─────────────────────────

async function boot() {
  const pre = $('boot-text');
  for (const line of config.bootLines) {
    const row = document.createElement('div');
    pre.appendChild(row);
    await typeInto(row, line, 26, () => sound.tick());
    await wait(220);
  }
  const btn = $('boot-btn');
  btn.hidden = false;
  gsap.fromTo(btn, { autoAlpha: 0, y: 10 }, { autoAlpha: 1, y: 0, duration: 0.6 });
  await new Promise<void>((r) => btn.addEventListener('click', () => r(), { once: true }));
  sound.init();
  sound.chime();
  await hide($('boot'), 0.6);
  $('hud').classList.remove('hidden');
}

// ───────────────────────── 1 · Intro ─────────────────────────

async function intro() {
  keyFor(edgeColor(textures.happy), 0.07);
  // el layout se recalcula si el celular rota a mitad de la escena
  stage.showImage(textures.happy, (portrait) => ({ maxW: 0.94, maxH: portrait ? 0.58 : 0.6, centerY: portrait ? 0.5 : 0.45 }));
  U().uReveal.value = 0;
  U().uLens.value = 0;
  resetAsciiButton();

  show($('intro'));
  const titleLines = ['¡Feliz cumpleaños,', `${config.name}!`];
  $('title').textContent = titleLines.join(' '); // solo para lectores de pantalla

  await assemble(3.2);
  if (params.has('still')) {
    lens(1, 0.4); // debug: se queda en ASCII para comparar temas, con lente activo
    await new Promise(() => {});
  }
  await wait(500);
  sound.chime();
  await reveal(1, 1.9, [innerWidth / 2, innerHeight * 0.58]);
  // el título vive dentro del shader: con el botón A (o el dedo) también se vuelve ASCII
  stage.title.set(titleLines);
  stage.title.pop();
  sound.pop();

  lens(1, 0.8, 0.4);
  show($('intro-hint'));
  await wait(2600);
  const next = $('to-cake');
  show(next);
  await new Promise<void>((r) => next.addEventListener('click', () => r(), { once: true }));
  hide($('intro'));
  await dissolve(); // la lluvia se lleva también al título, letra por letra
  stage.title.hide();
}

// ───────────────────────── 2 · Pastel ─────────────────────────

async function cakeStage() {
  keyFor('#fff4d6', 0.05);
  stage.showScene(cake);
  U().uReveal.value = 0;
  resetAsciiButton();
  show($('cake'));
  stage.title.hide();

  // los controles funcionan desde que se ven: un botón visible que no responde rompe la confianza
  const allOut = new Promise<void>((r) => (resolveAllOut = r));
  const stopBlowing = setupBlowControls();

  await assemble(2.2);
  sound.chime();
  await reveal(1, 1.6, [innerWidth / 2, innerHeight / 2]);

  if (params.has('blow')) setTimeout(() => cake.blowAll(), 800);
  await allOut;
  stopBlowing();

  // ¡celebración!
  hide($('blow-controls'));
  hide($('blow-meter'));
  hide($('cake-hint'));
  sound.pop();
  setTimeout(() => sound.pop(), 350);
  setTimeout(() => sound.pop(), 700);
  sound.playBirthday();
  const lines = ['¡Feliz cumpleaños,', `${config.name}!`];
  $('cake-title').textContent = lines.join(' '); // solo para lectores de pantalla
  stage.title.set(lines);
  stage.title.pop();
  spawnDancers($('dancers'), dancerUrl, 2);

  await wait(3200);
  cake.showGift();
  sound.chime();
  await wait(1600);
  show($('gift-hint'));

  await new Promise<void>((r) => (resolveGift = r));
  hide($('gift-hint'));
}

/** Conecta micrófono + botón de mantener. Devuelve la función que lo desconecta todo. */
function setupBlowControls(): () => void {
  const meter = $('blow-meter').firstElementChild as HTMLElement;
  let holding = false;
  let usingMic = false;
  let micStarting = false;

  const hold = $('hold-btn');
  const press = (e: Event) => {
    e.preventDefault();
    holding = true;
    hold.classList.add('active');
  };
  const release = () => {
    holding = false;
    hold.classList.remove('active');
  };
  hold.addEventListener('pointerdown', press);
  window.addEventListener('pointerup', release);
  window.addEventListener('pointercancel', release);

  const mic = $('mic-btn');
  const onMic = async () => {
    // un segundo toque mientras se pide permiso abriría un segundo stream que nadie cierra
    if (usingMic || micStarting || !sound.context) return;
    micStarting = true;
    mic.textContent = '🎤 escuchando… ¡sopla!';
    try {
      usingMic = await blow.start(sound.context);
      if (usingMic) mic.classList.add('active');
    } catch {
      mic.textContent = 'sin micrófono: usa el botón 👉';
      mic.setAttribute('disabled', '');
    } finally {
      micStarting = false;
    }
  };
  mic.addEventListener('click', onMic);

  let holdLevel = 0;
  const off = stage.onFrame((dt) => {
    holdLevel += ((holding ? 1 : 0) - holdLevel) * Math.min(1, dt * 6);
    const s = Math.max(holdLevel, usingMic ? blow.read() : 0);
    cake.blowStrength = s;
    meter.style.transform = `scaleX(${s})`;
  });

  return () => {
    off();
    blow.stop();
    cake.blowStrength = 0;
    hold.removeEventListener('pointerdown', press);
    mic.removeEventListener('click', onMic);
    window.removeEventListener('pointerup', release);
    window.removeEventListener('pointercancel', release);
  };
}

// ───────────────────────── 3 · Carta ─────────────────────────

/**
 * Abre la carta. La primera vez se escribe con máquina de escribir; al volver a abrirla
 * desde el menú ("ver carta") aparece completa. Resuelve cuando ella la cierra.
 */
async function openLetter(typewriter: boolean) {
  const layer = $('letter');
  const close = $('close-letter');
  close.classList.add('hidden');
  show(layer);
  gsap.fromTo('.paper', { y: 80, rotate: -4, scale: 0.9 }, { y: 0, rotate: -1, scale: 1, duration: 1, ease: 'back.out(1.6)' });
  const paper = document.querySelector<HTMLElement>('.paper')!;

  if (typewriter) await typeLetter(paper);
  else {
    fillLetter();
    paper.scrollTop = 0;
  }

  show(close);
  await new Promise<void>((r) => close.addEventListener('click', () => r(), { once: true }));
  sound.whoosh();
  await hide(layer, 0.4);
}

/** Carta completa de una vez (al volver a abrirla). */
function fillLetter() {
  $('letter-title').textContent = config.letterTitle;
  const body = $('letter-body');
  body.innerHTML = '';
  for (const para of config.letter) {
    const p = document.createElement('p');
    p.textContent = para;
    body.appendChild(p);
  }
  $('letter-sign').textContent = `— ${config.from} ♥`;
}

async function typeLetter(paper: HTMLElement) {
  $('letter-title').textContent = '';
  $('letter-body').innerHTML = '';
  $('letter-sign').textContent = '';
  await wait(700);

  // la carta es larga: tocarla la completa de una vez, para leer al ritmo de cada quien
  let skipped = false;
  const skip = () => skipped;
  paper.addEventListener('pointerdown', () => (skipped = true), { once: true });
  const hint = document.createElement('p');
  hint.className = 'skip-hint';
  hint.textContent = 'toca la carta para leerla completa';
  paper.prepend(hint);

  // mientras escribe, la vista sigue al cursor; si ella la completó, se queda donde está leyendo
  const follow = () => {
    if (!skipped) paper.scrollTop = paper.scrollHeight;
  };
  const soft = () => {
    follow();
    if (Math.random() < 0.45) sound.tick();
  };
  await typeInto($('letter-title'), config.letterTitle, 45, soft, skip);
  for (const para of config.letter) {
    const p = document.createElement('p');
    $('letter-body').appendChild(p);
    await typeInto(p, para, 16, soft, skip);
    if (!skipped) await wait(350);
  }
  await typeInto($('letter-sign'), `— ${config.from} ♥`, 45, soft, skip);
  hint.remove();
  sound.chime();
  follow();
}

// ───────────────────────── 4 · Menú (después de la carta) ─────────────────────────

/**
 * Al cerrar la carta, Alicia se queda en la escena del pastel con un menú de botones 3D.
 * "ver carta" la vuelve a abrir; "jugar" abre los 21 retos.
 */
function startMenu() {
  let busy = false;
  menuHandler = async (action) => {
    if (busy) return;
    busy = true;
    sound.chime();
    cake.hideMenu();
    if (action === 'letter') await openLetter(false);
    else await enterGame();
    cake.showMenu();
    busy = false;
  };
  cake.showMenu();
  sound.pop();
}

// ───────────────────────── 5 · Juego ─────────────────────────

/** Del pastel al juego y de vuelta, con la lluvia ASCII como cortina en ambas direcciones. */
async function enterGame(level?: number) {
  cake.setActive(false);
  hide($('cake'));
  $('ascii-btn').classList.add('hidden');
  await dissolve();
  stage.title.hide();
  stage.showScene(game.gs);
  keyFor('#fff4d6', 0.05);
  U().uReveal.value = 0;
  const done = game.run(level);
  await assemble(1.2);
  await reveal(1, 0.8, [innerWidth / 2, innerHeight / 2]);
  await done;

  await dissolve();
  stage.showScene(cake);
  stage.title.set(['¡Feliz cumpleaños,', `${config.name}!`]);
  // de vuelta al pastel ya celebrado: nada de controles de soplar ni pistas viejas
  for (const id of ['blow-controls', 'blow-meter', 'cake-hint', 'gift-hint']) $(id).classList.add('hidden');
  show($('cake'));
  $('ascii-btn').classList.remove('hidden');
  cake.setActive(true);
  await assemble(1.2);
  await reveal(1, 0.8, [innerWidth / 2, innerHeight / 2]);
}

// ───────────────────────── notitas de los globos ─────────────────────────

let noteIndex = 0;
let noteTimer = 0;
/** Notita flotante: sin texto, toma la siguiente nota de los globos. */
function showNote(text?: string) {
  const el = $('note');
  const notes = config.balloonNotes;
  el.querySelector('p')!.textContent = text ?? notes[noteIndex++ % notes.length];
  el.classList.remove('hidden');
  gsap.fromTo(
    el,
    { autoAlpha: 0, y: -40, rotate: -10, scale: 0.6 },
    { autoAlpha: 1, y: 0, rotate: -2, scale: 1, duration: 0.6, ease: 'back.out(2)', overwrite: true },
  );
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => hide(el, 0.4), 4200);
}

// ───────────────────────── PROTOTIPO: 3D hecho de caracteres ─────────────────────────

/** ?scene=proto — escena de prueba para aprobar el estilo antes de construir la pieza completa. */
async function proto() {
  applyTheme(U(), 'density');
  keyFor('#000000', 0.02);
  // glifos delgados (400) y al 80% de la celda: cada letra "respira", se lee como ASCII y no como bloques
  await document.fonts.load('400 64px "JetBrains Mono"');
  // en celular hacen falta más columnas para que el nombre se lea: celdas más finas
  stage.setGlyphs(innerWidth < 700 ? 1.05 : 1.5, { scale: 0.8, weight: 400 });
  const showcase = new AsciiShowcase(canvas, config.name, () => sound.pop());
  stage.showScene(showcase);
  U().uReveal.value = 0;
  await assemble(2.4);
}

// ───────────────────────── controles globales ─────────────────────────

function hud() {
  const mute = $('mute-btn');
  mute.addEventListener('click', () => {
    const m = sound.toggleMute();
    mute.textContent = m ? '×' : '♪';
    mute.classList.toggle('off', m);
  });
  // "modo ASCII": vuelve todo a caracteres y regresa
  const ascii = $('ascii-btn');
  ascii.addEventListener('click', () => {
    const toAscii = U().uReveal.value > 0.5;
    ascii.classList.toggle('active', toAscii);
    document.body.classList.toggle('ascii-ui', toAscii); // la interfaz cambia a estilo terminal
    sound.whoosh();
    reveal(toAscii ? 0 : 1, 1.2, [innerWidth / 2, innerHeight / 2]);
  });
}

// ───────────────────────── arranque ─────────────────────────

async function main() {
  // la fuente de la terminal tiene que existir antes de dibujar el atlas de glifos
  await document.fonts.load('700 64px "JetBrains Mono"');
  await document.fonts.load('700 64px Fredoka'); // el título se dibuja en canvas: la fuente debe estar lista
  stage = new Stage(canvas);
  applyTheme(stage.uniforms, theme);

  textures = {
    happy: await loadTexture(happyUrl),
    cumple: await loadTexture(cumpleUrl),
  };

  // el prototipo va solo: si el pastel existiera, sus controles también escucharían el canvas
  if (debugScene === 'proto') {
    $('boot').classList.add('hidden');
    $('hud').classList.remove('hidden');
    document.addEventListener('click', () => sound.init(), { once: true });
    hud();
    await proto();
    return;
  }

  const candles = config.candleStyle === 'numeros' ? String(config.age) : config.candles;
  cake = new CakeScene(canvas, candles, {
    onCandleOut: () => sound.pop(),
    onAllOut: () => resolveAllOut?.(),
    onGiftOpened: () => resolveGift?.(),
    onTap: () => sound.pop(),
    onBalloonPop: () => {
      sound.pop();
      showNote();
    },
    onFigureTap: () => sound.chime(),
    onMenu: (action) => menuHandler?.(action),
  });
  // los muñequitos se cargan UNA vez y los usan el pastel y el juego
  const models = await loadFigureModels(figureUrls);
  cake.addFigures(models);
  game = new Game(canvas, models, sound);

  // ?scene=game[&level=N] — directo al juego (y a un nivel), para probar
  if (debugScene === 'game') {
    $('boot').classList.add('hidden');
    $('hud').classList.remove('hidden');
    document.addEventListener('click', () => sound.init(), { once: true });
    sound.keepAlive();
    hud();
    const lv = params.get('level');
    stage.showScene(cake);
    U().uAssemble.value = 1;
    U().uReveal.value = 1;
    await enterGame(lv ? Number(lv) - 1 : undefined);
    startMenu();
    return;
  }
  hud();

  if (debugScene) {
    $('boot').classList.add('hidden');
    $('hud').classList.remove('hidden');
    // iOS solo desbloquea audio con 'click'/'touchend', no con 'pointerdown'
    document.addEventListener('click', () => sound.init(), { once: true });
  }
  sound.keepAlive();

  const order = ['boot', 'intro', 'cake', 'letter'] as const;
  const startAt = Math.max(0, order.indexOf((debugScene ?? 'boot') as (typeof order)[number]));

  if (startAt <= 0) await boot();
  if (startAt <= 1) await intro();
  if (startAt <= 2) await cakeStage();
  else if (startAt === 3) {
    stage.showScene(cake);
    U().uAssemble.value = 1;
    U().uReveal.value = 1;
  }
  await openLetter(true);
  startMenu();
}

main();
