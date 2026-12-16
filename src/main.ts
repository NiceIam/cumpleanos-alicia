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
import { $, typeInto, show, hide, wait, spawnDancers, IS_PC, isAct } from './ui/overlay';
import { THEMES, applyTheme, type ThemeName } from './ascii/themes';

import happyUrl from './assets/happy-birthday.webp';
import cumpleUrl from './assets/cumple.webp';
import dancerUrl from './assets/dancer.gif';
import dancer2Url from './assets/dancer2.gif';
import dibujo from './assets/dibujo.txt?raw';
// GIFs de los globos: todo lo que haya en assets/gatitos (si está vacía, solo sale la notita)
const catGifs = Object.values(
  import.meta.glob<string>('./assets/gatitos/*.{gif,webp,png,jpg,jpeg,mp4,webm}', { eager: true, query: '?url', import: 'default' }),
);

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
/** el menú del pastel (jugar / ver carta) ya existe: habilita sus atajos de teclado */
let menuReady = false;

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
  const body = $('term-body');
  const win = $('term-window');
  const scroll = () => (body.scrollTop = body.scrollHeight);
  // la ventana "enciende" como un monitor CRT
  gsap.fromTo(win, { autoAlpha: 0, scaleY: 0.02, scaleX: 0.6 }, { autoAlpha: 1, scaleY: 1, scaleX: 1, duration: 0.55, ease: 'expo.out' });
  await wait(700);

  for (const line of config.bootLines) {
    if (line === '{dibujo}') {
      await printArt(pre, dibujo, scroll);
      await wait(400);
      continue;
    }
    const row = document.createElement('div');
    pre.appendChild(row);
    scroll();
    if (line === '{login}') {
      row.className = 'out dim';
      row.textContent = `último acceso: ${loginStamp()} en ttys021`;
      await wait(500);
    } else if (line.startsWith('{progreso}')) {
      await progressBar(row, line.slice(10).trim() || 'archivo');
    } else if (line.startsWith('$ ')) {
      // comando: el prompt aparece y el resto se "teclea"
      row.innerHTML = '<span class="prompt">$</span> ';
      await wait(300);
      await typeInto(row, line.slice(2), 38, () => sound.tick());
      await wait(320);
    } else if (line.startsWith('[ OK ]')) {
      await taskLine(row, line.slice(6));
    } else {
      row.className = 'out';
      row.textContent = line;
      await wait(240);
    }
  }

  // queda el último comando escrito, esperando "enter"
  const btn = $('boot-btn');
  btn.hidden = false;
  scroll();
  await typeInto($('boot-cmd'), config.bootCommand, 45, () => sound.tick());
  btn.querySelector('.caret')?.classList.add('on');
  gsap.fromTo('.term-key', { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6 });
  await new Promise<void>((r) => {
    const onKey = (e: KeyboardEvent) => e.key === 'Enter' && done();
    const done = () => {
      window.removeEventListener('keydown', onKey);
      r();
    };
    btn.addEventListener('click', done, { once: true });
    window.addEventListener('keydown', onKey);
  });
  sound.init(); // el audio solo arranca tras un gesto del usuario
  sound.chime();
  btn.setAttribute('disabled', '');
  gsap.set('.term-key', { autoAlpha: 0 });

  // se apaga como un monitor viejo: se aplasta a una línea y luego a un punto
  await gsap
    .timeline()
    .to(win, { scaleY: 0.012, duration: 0.22, ease: 'power3.in' })
    .to(win, { scaleX: 0, duration: 0.18, ease: 'power3.in' })
    .to(win, { autoAlpha: 0, duration: 0.1 });
  await hide($('boot'), 0.4);
  $('hud').classList.remove('hidden');
}

function loginStamp() {
  const d = new Date();
  const fecha = d.toLocaleDateString('es-CO', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/[.,]/g, '');
  const hora = d.toLocaleTimeString('es-CO', { hour: '2-digit', minute: '2-digit', hour12: false });
  return `${fecha} ${hora}`;
}

const SPIN = ['⠋', '⠙', '⠹', '⠸', '⠼', '⠴', '⠦', '⠧', '⠇', '⠏'];

/** Tarea del sistema: "[ ⠋ ] texto" girando un momento, luego "[ OK ] texto". */
async function taskLine(row: HTMLElement, text: string) {
  row.className = 'out';
  const tag = document.createElement('span');
  tag.className = 'tag';
  row.append(tag, text);
  const turns = 5 + Math.floor(Math.random() * 6);
  for (let i = 0; i < turns; i++) {
    tag.textContent = `[ ${SPIN[i % SPIN.length]}  ]`;
    await wait(60);
  }
  tag.textContent = '[ OK ]';
  tag.className = 'tag ok';
  sound.tick();
  await wait(120);
}

/** Barra de descarga con velocidad irregular, como una de verdad. */
async function progressBar(row: HTMLElement, file: string) {
  row.className = 'out';
  const W = 16;
  let pct = 0;
  while (pct < 100) {
    pct = Math.min(100, pct + 3 + Math.random() * 11);
    const fill = Math.round((pct / 100) * W);
    const speed = (1.4 + Math.random() * 1.6).toFixed(1);
    row.textContent = `${file} [${'█'.repeat(fill)}${'·'.repeat(W - fill)}] ${String(Math.floor(pct)).padStart(3)}%  ${pct < 100 ? speed + ' MB/s' : 'listo'}`;
    await wait(50 + Math.random() * 90);
  }
  await wait(200);
}

/** Imprime un dibujo (texto braille/ASCII) línea por línea, escalado para que quepa en pantalla. */
async function printArt(parent: HTMLElement, text: string, onLine?: () => void) {
  const lines = text.replace(/\s+$/, '').split('\n');
  const cols = Math.max(...lines.map((l) => [...l].length));
  const el = document.createElement('div');
  el.className = 'boot-art';
  parent.appendChild(el);

  // mide el ancho real de un carácter braille con la fuente que el navegador termine usando
  const probe = document.createElement('span');
  probe.textContent = '⣿'.repeat(20);
  probe.style.fontSize = '100px';
  el.appendChild(probe);
  const charRatio = probe.getBoundingClientRect().width / 20 / 100 || 0.6;
  probe.remove();

  const fit = () => {
    const byWidth = parent.clientWidth / (cols * charRatio);
    const byHeight = (window.innerHeight * 0.4) / lines.length;
    el.style.fontSize = `${Math.min(byWidth, byHeight, 14).toFixed(2)}px`;
  };
  fit();
  window.addEventListener('resize', fit);

  for (let i = 0; i < lines.length; i++) {
    const row = document.createElement('div');
    row.textContent = lines[i] || ' ';
    el.appendChild(row);
    onLine?.();
    if (i % 3 === 0) sound.tick();
    await wait(28);
  }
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
  spawnDancers($('dancers'), [dancerUrl, dancer2Url], 2);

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
  // PC: mantener espacio = mantener el botón
  const keyDown = (e: KeyboardEvent) => {
    if (e.code !== 'Space') return;
    e.preventDefault();
    if (!e.repeat) press(e);
  };
  const keyUp = (e: KeyboardEvent) => e.code === 'Space' && release();
  window.addEventListener('keydown', keyDown);
  window.addEventListener('keyup', keyUp);
  if (IS_PC) hold.textContent = 'mantén espacio (o este botón) para soplar';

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
    window.removeEventListener('keydown', keyDown);
    window.removeEventListener('keyup', keyUp);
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
  hint.textContent = IS_PC ? 'haz clic o presiona espacio para leerla completa' : 'toca la carta para leerla completa';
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
  menuReady = true;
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

// ───────────────────────── Teclado (PC) ─────────────────────────

/**
 * Atajos fuera del juego (el juego tiene los suyos en Game.ts). Cada uno solo actúa si su
 * pantalla está a la vista, así que no hace falta llevar un estado aparte.
 *  intro → enter/espacio: "hay algo más"   ·  regalo → enter/espacio: abrirlo
 *  carta → espacio: completarla; enter/esc: cerrarla   ·  menú → J: jugar, C: ver carta
 */
function setupKeyboard() {
  const visible = (id: string) => !$(id).classList.contains('hidden');
  window.addEventListener('keydown', (e) => {
    if (e.repeat || visible('game')) return; // el juego maneja su propio teclado
    const act = isAct(e.code);
    if (act && document.activeElement instanceof HTMLButtonElement) return; // Tab + enter: el botón ya se activa solo

    if (visible('letter')) {
      const close = $('close-letter');
      if (!close.classList.contains('hidden')) {
        if (e.code === 'Enter' || e.code === 'Escape') close.click();
      } else if (act || e.code === 'Escape') {
        e.preventDefault();
        document.querySelector('.paper')?.dispatchEvent(new PointerEvent('pointerdown'));
      }
      return;
    }
    if (visible('intro') && act && visible('to-cake')) {
      e.preventDefault();
      $('to-cake').click();
    } else if (visible('cake') && act && visible('gift-hint')) {
      e.preventDefault();
      cake.tryOpenGift();
    } else if (menuReady && visible('cake') && menuHandler) {
      if (e.code === 'KeyJ' || e.code === 'Digit1') menuHandler('play');
      else if (e.code === 'KeyC' || e.code === 'Digit2') menuHandler('letter');
    }
  });
  if (IS_PC) {
    $('intro-hint').textContent = 'pasa el mouse por la pantalla ✦';
    $('gift-hint').textContent = 'hay un regalo para ti 🎁 haz clic o presiona enter';
  }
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
/** Baraja de gatitos: salen todos en orden aleatorio antes de repetir uno. */
let catDeck: string[] = [];
function nextCat(): string | null {
  if (!catGifs.length) return null;
  if (!catDeck.length) catDeck = [...catGifs].sort(() => Math.random() - 0.5);
  return catDeck.pop()!;
}

function showNote(text?: string) {
  const el = $('note');
  const notes = config.balloonNotes;
  el.querySelector('p')!.textContent = text ?? notes[noteIndex++ % notes.length];
  const img = el.querySelector('img')!;
  const video = el.querySelector('video')!;
  const cat = text ? null : nextCat();
  // los GIF de Pinterest vienen como video: mp4 es 5-10 veces más liviano que un .gif
  const isVideo = !!cat && /\.(mp4|webm)$/i.test(cat);
  img.hidden = !cat || isVideo;
  video.hidden = !isVideo;
  el.classList.toggle('has-gif', !!cat);
  video.pause();
  if (isVideo) {
    video.src = cat!;
    video.currentTime = 0;
    video.play().catch(() => {}); // silenciado, así que el navegador lo deja arrancar solo
  } else if (cat) img.src = cat;
  // precarga el siguiente (las imágenes; los videos ya cargan rápido por ser livianos)
  const upcoming = catDeck[catDeck.length - 1];
  if (upcoming && !/\.(mp4|webm)$/i.test(upcoming)) new Image().src = upcoming;
  el.classList.remove('hidden');
  gsap.fromTo(
    el,
    { autoAlpha: 0, y: -40, rotate: -10, scale: 0.6 },
    { autoAlpha: 1, y: 0, rotate: -2, scale: 1, duration: 0.6, ease: 'back.out(2)', overwrite: true },
  );
  clearTimeout(noteTimer);
  noteTimer = window.setTimeout(() => hide(el, 0.4), el.classList.contains('has-gif') ? 5500 : 4200);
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
  setupKeyboard();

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
