import * as THREE from 'three';
import gsap from 'gsap';
import { GameScene } from './GameScene';
import type { MicroGame, Outcome } from './microgames';
import { LEVELS } from './levels';
import { config } from '../config';
import { FIGURE_NAMES } from '../scenes/figures';
import type { Sound } from '../audio/Sound';
import { $, show, hide, wait, IS_PC, isAct } from '../ui/overlay';
import { keepInView } from './kit';
import { PALETTE, toon, withOutline } from '../scenes/toon';

const SAVE_KEY = 'cumple-alicia-juego';

interface Progress {
  /** cuántos niveles están desbloqueados (1 = solo el primero) */
  unlocked: number;
  character: number | null;
}

function loadProgress(): Progress {
  try {
    const p = JSON.parse(localStorage.getItem(SAVE_KEY) ?? '');
    if (typeof p.unlocked === 'number') return { unlocked: p.unlocked, character: p.character ?? null };
  } catch {
    /* primera vez */
  }
  return { unlocked: 1, character: null };
}

/**
 * "21 retos para 21 años": selector de personaje, mapa de niveles y el ciclo de cada
 * microjuego (instrucción → jugar contra el reloj → resultado). El progreso se guarda
 * en el navegador: si cierra la página, sigue donde iba.
 */
export class Game {
  readonly gs = new GameScene();
  private progress = loadProgress();
  private micro: MicroGame | null = null;
  private exit: (() => void) | null = null;
  private readonly onDown = (e: PointerEvent) => this.pointer(e, 'down');
  private readonly onMove = (e: PointerEvent) => this.pointer(e, 'move');
  private dragging = false;
  /** teclas sostenidas y el "puntero" que mueven las flechas (para jugar sin mouse) */
  private readonly held = new Set<string>();
  private readonly cursor = new THREE.Vector3();
  private cardSkip: (() => void) | null = null;
  private selectStep: ((d: number) => void) | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly models: THREE.Group[],
    private readonly sound: Sound,
  ) {
    $('game-back').addEventListener('click', () => this.back());
    $('map-exit').addEventListener('click', () => this.exit?.());
    $('map-char').addEventListener('click', () => this.chooseCharacter());
  }

  /** Abre el juego. Resuelve cuando ella vuelve al pastel. `level` (debug) entra directo a ese nivel. */
  run(level?: number): Promise<void> {
    show($('game'));
    this.canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    const done = new Promise<void>((r) => (this.exit = r));
    if (level !== undefined && LEVELS[level]) {
      this.progress.character ??= 0;
      this.playLevel(level);
    } else if (this.progress.character === null || !this.models[this.progress.character]) this.chooseCharacter();
    else this.showMap();
    return done.then(() => {
      this.canvas.removeEventListener('pointerdown', this.onDown);
      window.removeEventListener('pointermove', this.onMove);
      window.removeEventListener('pointerup', this.onUp);
      window.removeEventListener('keydown', this.onKeyDown);
      window.removeEventListener('keyup', this.onKeyUp);
      this.held.clear();
      this.endMicro();
      this.gs.clearLevel();
      hide($('game'));
    });
  }

  private readonly onUp = (e: PointerEvent) => {
    this.dragging = false;
    if (this.micro) this.micro.up?.(this.gs.toWorld(e.clientX, e.clientY));
  };

  private save() {
    localStorage.setItem(SAVE_KEY, JSON.stringify(this.progress));
  }

  private screens(only: string | null) {
    (document.activeElement as HTMLElement | null)?.blur?.();
    for (const id of ['game-select', 'game-map', 'game-card', 'game-result', 'game-hud']) {
      $(id).classList.toggle('hidden', id !== only && !(only === 'game-play' && id === 'game-hud'));
    }
  }

  private back() {
    this.sound.whoosh();
    if (this.micro) {
      this.endMicro();
      this.showMap();
    } else if (!$('game-map').classList.contains('hidden')) this.exit?.();
    else this.showMap();
  }

  // ───────────────────────── selector de personaje ─────────────────────────

  private selectPicks: { obj: THREE.Group; index: number }[] = [];

  /**
   * Cada pantalla nueva incrementa la sesión. Un nivel que estaba esperando (p. ej. la tarjeta
   * de instrucción) revisa su sesión antes de arrancar: si ella ya volvió al mapa, no arranca.
   */
  private session = 0;

  private chooseCharacter() {
    this.session++;
    this.endMicro();
    this.gs.clearLevel();
    this.screens('game-select');
    const n = this.models.length;
    // horizontal: en fila. vertical (celular): cuadrícula 2×2, para que se vean grandes
    const grid = this.gs.halfW < this.gs.halfH;
    const cols = grid ? 2 : n;
    const rows = Math.ceil(n / cols);
    const spacing = grid ? Math.min(3.2, this.gs.halfW * 0.95) : Math.min(2.3, (this.gs.halfW * 2 - 1.2) / n);
    const scale = grid ? Math.min(2.1, spacing * 0.62) : Math.min(1.6, spacing * 0.75);
    let selected = this.progress.character ?? 0;
    this.selectPicks = [];

    // estrella que flota sobre el elegido
    const starShape = new THREE.Shape();
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2 + Math.PI / 2;
      const r = k % 2 ? 0.13 : 0.3;
      if (k === 0) starShape.moveTo(Math.cos(a) * r, Math.sin(a) * r);
      else starShape.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    const star = withOutline(
      new THREE.Mesh(new THREE.ExtrudeGeometry(starShape, { depth: 0.08, bevelEnabled: true, bevelSize: 0.03, bevelThickness: 0.03, bevelSegments: 2 }), toon(PALETTE.butter)),
      0.015,
    );
    this.gs.level.add(star);

    this.models.forEach((m, i) => {
      const fig = new THREE.Group();
      fig.add(m.clone());
      const podium = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.62, 0.3, 32), toon([PALETTE.pink, PALETTE.sky, PALETTE.mint, PALETTE.lilac][i % 4])), 0.015);
      podium.position.y = -0.15;
      const holder = new THREE.Group();
      holder.add(podium);
      holder.add(fig);
      const col = i % cols;
      const row = Math.floor(i / cols);
      holder.position.set((col - (cols - 1) / 2) * spacing, grid ? (rows / 2 - row - 0.75) * spacing * 1.25 : -0.9, 0);
      holder.scale.setScalar(scale);
      this.gs.level.add(holder);
      this.selectPicks.push({ obj: holder, index: i });
      gsap.from(holder.scale, { x: 0.001, y: 0.001, z: 0.001, duration: 0.9, delay: i * 0.12, ease: 'elastic.out(1, 0.5)' });
    });

    const mark = () => {
      $('select-name').textContent = FIGURE_NAMES[selected] ?? `Personaje ${selected + 1}`;
    };
    mark();
    this.gs.onUpdate((_dt, t) => {
      this.selectPicks.forEach((p, i) => {
        const fig = p.obj.children[1];
        // el elegido baila de frente (girar del todo le mostraría la espalda la mitad del tiempo)
        fig.rotation.y = i === selected ? Math.sin(t * 3) * 0.5 : Math.sin(t + i) * 0.25;
      });
      const pick = this.selectPicks[selected];
      if (pick) {
        star.position.set(pick.obj.position.x, pick.obj.position.y + scale * 1.35 + Math.sin(t * 3) * 0.08, 0.3);
        star.rotation.y = t * 2;
        star.scale.setScalar(scale * 0.8);
      }
    });

    const choose = (i: number) => {
      selected = i;
      this.sound.chime();
      const fig = this.selectPicks[i].obj.children[1];
      gsap.timeline().to(fig.position, { y: 0.6, duration: 0.18, ease: 'power2.out' }).to(fig.position, { y: 0, duration: 0.22, ease: 'power2.in' });
      mark();
    };
    this.selectTap = (x, y) => {
      const hit = this.gs.pick(x, y, this.selectPicks.map((p) => p.obj));
      const i = this.selectPicks.findIndex((p) => p.obj === hit);
      if (i >= 0) choose(i);
    };
    this.selectStep = (d) => choose((selected + d + n) % n);

    // onclick (asignar, no sumar): si entra al selector varias veces sin confirmar,
    // con addEventListener el botón acumulaba handlers viejos con otro personaje elegido
    const ok = $('select-ok');
    const confirm = () => {
      ok.onclick = null;
      this.selectTap = null;
      this.selectStep = null;
      this.progress.character = selected;
      this.save();
      this.sound.pop();
      this.showMap();
    };
    ok.onclick = confirm;
  }

  private selectTap: ((x: number, y: number) => void) | null = null;

  // ───────────────────────── mapa de niveles ─────────────────────────

  private showMap() {
    this.session++;
    this.endMicro();
    this.gs.clearLevel();
    this.screens('game-map');
    // el personaje elegido saluda en el fondo
    const hero = this.hero();
    hero.position.set(this.gs.halfW - 1.3, -this.gs.halfH + 0.4, 0);
    hero.scale.setScalar(1.4);
    this.gs.level.add(hero);
    keepInView(hero, this.gs.halfW, this.gs.halfH, 0.35); // medido: antes se cortaba abajo a la derecha
    this.gs.onUpdate((_dt, t) => (hero.rotation.y = Math.sin(t * 1.2) * 0.5));

    const grid = $('game-levels');
    grid.innerHTML = '';
    LEVELS.forEach((lv, i) => {
      const b = document.createElement('button');
      const open = i < this.progress.unlocked;
      const exists = !!lv.make;
      const done = i < this.progress.unlocked - 1;
      b.className = `lvl${open ? '' : ' locked'}${done ? ' done' : ''}${i === LEVELS.length - 1 ? ' final' : ''}${exists ? '' : ' soon'}`;
      b.innerHTML = `<b>${i + 1}</b><span></span>`;
      b.querySelector('span')!.textContent = open ? (exists ? lv.name : 'pronto') : '🔒';
      b.disabled = !open || !exists;
      b.addEventListener('click', () => this.playLevel(i));
      grid.appendChild(b);
    });
    $('map-progress').textContent = `${Math.min(this.progress.unlocked - 1, LEVELS.length)} / ${LEVELS.length} retos`;
  }

  private hero(): THREE.Group {
    const g = new THREE.Group();
    const m = this.models[this.progress.character ?? 0] ?? this.models[0];
    if (m) g.add(m.clone());
    return g;
  }

  // ───────────────────────── un nivel ─────────────────────────

  private async playLevel(i: number) {
    const def = LEVELS[i];
    if (!def.make) return;
    const session = ++this.session;
    this.endMicro();
    this.sound.whoosh();
    this.gs.clearLevel();

    // tarjeta de instrucción: número + palabra + cómo se juega
    const micro = def.make();
    this.screens('game-card');
    const card = $('game-card');
    card.querySelector('.num')!.textContent = `reto ${i + 1} de ${LEVELS.length}`;
    card.querySelector('.what')!.textContent = micro.title;
    const how = card.querySelector('.how')!;
    how.textContent = micro.hint;
    if (IS_PC && micro.keysHint) {
      const k = document.createElement('span');
      k.className = 'keys';
      k.textContent = `⌨  ${micro.keysHint}`;
      how.append(k);
    }
    gsap.fromTo(card, { scale: 0.6, rotate: -6, autoAlpha: 0 }, { scale: 1, rotate: 0, autoAlpha: 1, duration: 0.5, ease: 'back.out(2)' });
    this.sound.chime();
    await Promise.race([
      wait(IS_PC && micro.keysHint ? 3000 : 2200), // un poco más en PC: hay una línea extra que leer
      new Promise<void>((r) => {
        card.onpointerdown = () => r();
        this.cardSkip = r;
      }),
    ]);
    card.onpointerdown = null;
    this.cardSkip = null;
    if (session !== this.session) return; // ella volvió al mapa mientras leía la instrucción

    // a jugar
    this.screens('game-play');
    $('game-level').textContent = `${i + 1}`;
    this.micro = micro;
    const hero = this.hero();
    const friends = this.models
      .map((m, k) => ({ m, k }))
      .filter(({ k }) => k !== (this.progress.character ?? 0))
      .map(({ m }) => {
        const g = new THREE.Group();
        g.add(m.clone());
        return g;
      });
    micro.start({ gs: this.gs, hero, friends, sound: this.sound, setStatus: (s) => ($('game-status').textContent = s) });
    this.held.clear();
    if (hero.parent) hero.getWorldPosition(this.cursor).setZ(0).add(new THREE.Vector3(0, 0.45, 0));
    else this.cursor.set(0, 0, 0);

    const bar = $('game-timer').firstElementChild as HTMLElement;
    let left = micro.duration;
    const outcome = await new Promise<Outcome>((resolve) => {
      this.gs.onUpdate((dt, t) => {
        if (this.micro !== micro) return;
        this.arrowMove(dt, micro);
        left -= dt;
        bar.style.transform = `scaleX(${Math.max(0, left / micro.duration)})`;
        bar.classList.toggle('hurry', left < micro.duration * 0.3);
        const r = micro.update(dt, t);
        if (r) resolve(r);
        else if (left <= 0) resolve(micro.onTimeUp);
      });
      this.resolveMicro = () => resolve(null);
    });
    if (this.micro !== micro || !outcome) return; // salió con la flecha
    this.micro = null;
    await this.result(i, outcome);
  }

  private resolveMicro: (() => void) | null = null;

  private endMicro() {
    this.micro = null;
    this.resolveMicro?.();
    this.resolveMicro = null;
  }

  private async result(i: number, outcome: 'win' | 'lose') {
    const win = outcome === 'win';
    if (win) {
      this.sound.chime();
      this.gs.confetti.burst(new THREE.Vector3(0, -1, 0), 220, 1);
      if (i + 1 >= this.progress.unlocked) {
        this.progress.unlocked = Math.min(LEVELS.length + 1, i + 2);
        this.save();
      }
    } else this.sound.pop();

    await wait(500);
    this.screens('game-result');
    const box = $('game-result');
    const isFinal = win && i === LEVELS.length - 1;
    box.classList.toggle('final', isFinal);
    box.querySelector('h2')!.textContent = isFinal ? config.gameFinal.title : win ? '¡Lo lograste!' : '¡Casi!';
    box.querySelector('p')!.textContent = isFinal
      ? `${config.gameFinal.message}\n\n— ${config.from} ♥`
      : win
        ? `reto ${i + 1} superado ✦`
        : 'inténtalo otra vez, tú puedes';
    if (isFinal) {
      for (let k = 0; k < 5; k++) setTimeout(() => this.gs.confetti.burst(new THREE.Vector3((k - 2) * 1.5, 0, 0), 120, 1), k * 300);
    }
    const next = $<HTMLButtonElement>('res-next');
    const retry = $('res-retry');
    const nextDef = LEVELS[i + 1];
    next.classList.toggle('hidden', !win || !nextDef?.make);
    gsap.fromTo(box, { scale: 0.7, autoAlpha: 0 }, { scale: 1, autoAlpha: 1, duration: 0.45, ease: 'back.out(2)' });

    const choice = await new Promise<'next' | 'retry' | 'map'>((r) => {
      next.onclick = () => r('next');
      retry.onclick = () => r('retry');
      $('res-map').onclick = () => r('map');
    });
    if (choice === 'next') this.playLevel(i + 1);
    else if (choice === 'retry') this.playLevel(i);
    else this.showMap();
  }

  // ───────────────────────── entrada ─────────────────────────

  private pointer(e: PointerEvent, kind: 'down' | 'move') {
    if (kind === 'down') {
      if (this.selectTap) {
        this.selectTap(e.clientX, e.clientY);
        return;
      }
      this.dragging = true;
    }
    const m = this.micro;
    if (!m) return;
    const p = this.gs.toWorld(e.clientX, e.clientY);
    this.cursor.copy(p); // el teclado sigue desde donde quedó el mouse
    if (kind === 'down') m.down?.(p);
    // arrastrar con el dedo, o mover el mouse sin hacer clic (más cómodo en computador)
    else if (this.dragging || e.pointerType === 'mouse') m.move?.(p);
  }

  // ───────────────────────── teclado (PC) ─────────────────────────

  private readonly onKeyDown = (e: KeyboardEvent) => {
    const code = e.code;
    const act = isAct(code);
    // navegando con Tab: Enter/Espacio ya activan el botón enfocado, no duplicar
    if (act && document.activeElement instanceof HTMLButtonElement) return;
    if (code === 'Escape') {
      e.preventDefault();
      this.back();
      return;
    }
    const visible = (id: string) => !$(id).classList.contains('hidden');

    if (this.micro) {
      if (act || code.startsWith('Arrow')) e.preventDefault(); // que la página no haga scroll
      if (e.repeat) return; // mantener la tecla no cuenta como muchos toques
      this.held.add(code);
      if (this.micro.key?.(code)) return;
      if (act) this.micro.down?.(this.cursor.clone());
      return;
    }
    if (visible('game-card')) {
      if (act) this.cardSkip?.();
    } else if (visible('game-select')) {
      if (code === 'ArrowLeft' || code === 'ArrowUp') this.selectStep?.(-1);
      else if (code === 'ArrowRight' || code === 'ArrowDown') this.selectStep?.(1);
      else if (act) $('select-ok').click();
    } else if (visible('game-map')) {
      // Enter: el siguiente reto pendiente (o el último, si ya los ganó todos)
      if (!act) return;
      const i = Math.min(this.progress.unlocked, LEVELS.length) - 1;
      if (LEVELS[i]?.make) this.playLevel(i);
    } else if (visible('game-result')) {
      const next = $('res-next');
      if (act) (next.classList.contains('hidden') ? $('res-retry') : next).click();
      else if (code === 'KeyR') $('res-retry').click();
      else if (code === 'KeyM') $('res-map').click();
    }
    if (act) e.preventDefault();
  };

  private readonly onKeyUp = (e: KeyboardEvent) => {
    // solo "suelta" si esa tecla se presionó durante el reto (no la que saltó la tarjeta)
    const wasHeld = this.held.delete(e.code);
    if (wasHeld && this.micro && isAct(e.code)) this.micro.up?.(this.cursor.clone());
  };

  /** Flechas sostenidas: mueven el puntero como si arrastrara el dedo. */
  private arrowMove(dt: number, m: MicroGame) {
    const dx = (this.held.has('ArrowRight') ? 1 : 0) - (this.held.has('ArrowLeft') ? 1 : 0);
    const dy = (this.held.has('ArrowUp') ? 1 : 0) - (this.held.has('ArrowDown') ? 1 : 0);
    if (!dx && !dy) return;
    const v = 7.5 * dt;
    this.cursor.x = THREE.MathUtils.clamp(this.cursor.x + dx * v, -this.gs.halfW, this.gs.halfW);
    this.cursor.y = THREE.MathUtils.clamp(this.cursor.y + dy * v, -this.gs.halfH, this.gs.halfH);
    m.move?.(this.cursor.clone());
  }
}
