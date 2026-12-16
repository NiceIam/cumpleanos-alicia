import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import gsap from 'gsap';
import type { GameScene } from './GameScene';
import type { Sound } from '../audio/Sound';
import { PALETTE, toon, withOutline } from '../scenes/toon';
import { squash, hop, balloon, cakeSlice } from './kit';

export type Outcome = 'win' | 'lose' | null;

export interface MicroCtx {
  gs: GameScene;
  /** el muñequito elegido (alto 1, apoyado en y = 0) */
  hero: THREE.Group;
  /** los otros muñequitos (para la carrera y la fiesta final) */
  friends: THREE.Group[];
  sound: Sound;
  setStatus(text: string): void;
}

/**
 * Un microjuego: instrucción de una palabra, un solo gesto, pocos segundos.
 * Así cada nivel puede ser distinto sin que ninguno sea un juego "a medias".
 */
export interface MicroGame {
  title: string;
  hint: string;
  duration: number;
  /** qué pasa si se acaba el tiempo */
  onTimeUp: 'win' | 'lose';
  start(ctx: MicroCtx): void;
  update(dt: number, t: number): Outcome;
  down?(p: THREE.Vector3): void;
  move?(p: THREE.Vector3): void;
  /** soltar el dedo (juegos de mantener presionado) */
  up?(p: THREE.Vector3): void;
  /** Cómo se juega en computador. Se muestra en la tarjeta de instrucción solo en PC. */
  keysHint?: string;
  /**
   * Tecla presionada (KeyboardEvent.code). Devuelve true si el juego la manejó.
   * Si no, Game aplica los controles comunes: flechas mueven el "puntero" (como arrastrar)
   * y espacio/enter equivalen a tocar y soltar en ese punto.
   */
  key?(code: string): boolean;
}

export interface LevelDef {
  name: string;
  /** sin `make` = nivel que todavía no existe ("pronto") */
  make?: () => MicroGame;
}

const clamp = THREE.MathUtils.clamp;

// ───────────────────────── 1 · ¡ATRAPA! ─────────────────────────


export function catchCake(): MicroGame {
  const need = 5;
  let ctx: MicroCtx;
  let targetX = 0;
  let caught = 0;
  let spawn = 0;
  const slices: { obj: THREE.Group; vy: number; spin: number }[] = [];
  const S = 1.3;

  return {
    title: '¡ATRAPA!',
    hint: `arrastra a tu muñequito y atrapa ${need} porciones de pastel`,
    keysHint: '← → o el mouse para moverte',
    duration: 10,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      c.hero.position.set(0, -c.gs.halfH + 0.3, 0);
      c.hero.scale.setScalar(S);
      c.gs.level.add(c.hero);
      c.setStatus(`0/${need}`);
    },
    down(p) {
      targetX = p.x;
    },
    move(p) {
      targetX = p.x;
    },
    update(dt) {
      const { gs, hero } = ctx;
      targetX = clamp(targetX, -gs.halfW + 0.8, gs.halfW - 0.8);
      const dx = targetX - hero.position.x;
      hero.position.x += dx * Math.min(1, dt * 12);
      hero.rotation.z = clamp(-dx * 0.15, -0.35, 0.35); // se inclina al correr

      spawn -= dt;
      if (spawn <= 0) {
        spawn = 0.75;
        const obj = cakeSlice();
        obj.position.set((Math.random() * 2 - 1) * (gs.halfW - 1), gs.halfH + 0.6, 0);
        gs.level.add(obj);
        slices.push({ obj, vy: 3 + Math.random() * 1.4, spin: (Math.random() - 0.5) * 3 });
      }
      for (let i = slices.length - 1; i >= 0; i--) {
        const s = slices[i];
        s.obj.position.y -= s.vy * dt;
        s.obj.rotation.y += s.spin * dt;
        const hy = hero.position.y;
        const inHands = Math.abs(s.obj.position.x - hero.position.x) < 0.8 && s.obj.position.y < hy + S * 1.15 && s.obj.position.y > hy + S * 0.35;
        if (inHands) {
          gs.level.remove(s.obj);
          slices.splice(i, 1);
          caught++;
          ctx.setStatus(`${caught}/${need}`);
          ctx.sound.pop();
          squash(hero, S);
          gs.confetti.burst(s.obj.position.clone(), 30, 0.5);
        } else if (s.obj.position.y < -gs.halfH - 1) {
          gs.level.remove(s.obj);
          slices.splice(i, 1);
        }
      }
      return caught >= need ? 'win' : null;
    },
  };
}

// ───────────────────────── 2 · ¡REVIENTA! ─────────────────────────


export function popBalloons(): MicroGame {
  const need = 8;
  let ctx: MicroCtx;
  let popped = 0;
  let spawn = 0;
  const colors = [PALETTE.pink, PALETTE.sky, PALETTE.butter, PALETTE.lilac, PALETTE.mint, PALETTE.rose];
  const list: { obj: THREE.Group; vy: number; seed: number; x0: number }[] = [];
  const S = 1.1;

  return {
    title: '¡REVIENTA!',
    hint: `toca ${need} globos antes de que se escapen`,
    keysHint: 'haz clic en los globos',
    duration: 9,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      c.hero.position.set(0, -c.gs.halfH + 0.2, 0.5);
      c.hero.scale.setScalar(S);
      c.gs.level.add(c.hero);
      c.setStatus(`0/${need}`);
    },
    down(p) {
      // el globo más cercano al dedo (con tolerancia generosa: es un juego de celular)
      let best = -1;
      let bestD = 0.75;
      list.forEach((b, i) => {
        const d = Math.hypot(p.x - b.obj.position.x, p.y - b.obj.position.y);
        if (d < bestD) {
          bestD = d;
          best = i;
        }
      });
      if (best < 0) return;
      const b = list[best];
      list.splice(best, 1);
      ctx.gs.confetti.burst(b.obj.position.clone(), 50, 0.55);
      gsap.to(b.obj.scale, { x: 1.4, y: 1.4, z: 1.4, duration: 0.07, onComplete: () => void ctx.gs.level.remove(b.obj) });
      popped++;
      ctx.setStatus(`${popped}/${need}`);
      ctx.sound.pop();
      hop(ctx.hero, 0.5);
    },
    update(dt, t) {
      const { gs } = ctx;
      spawn -= dt;
      if (spawn <= 0) {
        spawn = 0.5;
        const obj = balloon(colors[Math.floor(Math.random() * colors.length)]);
        const x0 = (Math.random() * 2 - 1) * (gs.halfW - 0.8);
        obj.position.set(x0, -gs.halfH - 1.2, 0);
        gs.level.add(obj);
        list.push({ obj, vy: 1.7 + Math.random() * 1, seed: Math.random() * 6, x0 });
      }
      for (let i = list.length - 1; i >= 0; i--) {
        const b = list[i];
        b.obj.position.y += b.vy * dt;
        b.obj.position.x = b.x0 + Math.sin(t * 1.5 + b.seed) * 0.35;
        b.obj.rotation.z = Math.sin(t * 1.2 + b.seed) * 0.12;
        if (b.obj.position.y > gs.halfH + 1.5) {
          gs.level.remove(b.obj);
          list.splice(i, 1);
        }
      }
      return popped >= need ? 'win' : null;
    },
  };
}

// ───────────────────────── 3 · ¡APILA! ─────────────────────────

export function stackCake(): MicroGame {
  const need = 4;
  const H = 0.42;
  const D = 1.2;
  const colors = [PALETTE.sponge, PALETTE.pink, PALETTE.butter, PALETTE.vanilla];
  let ctx: MicroCtx;
  let topX = 0;
  let topW = 2.6;
  let baseY = 0;
  let placed = 0;
  let mover: THREE.Mesh | null = null;
  let phase = 0;
  let speed = 1.6;
  let failAt = 0;
  let winAt = 0;
  let elapsed = 0;

  const layer = (w: number, color: string) =>
    withOutline(new THREE.Mesh(new RoundedBoxGeometry(w, H, D, 3, 0.07), toon(color)), 0.015);

  const nextMover = () => {
    mover = layer(topW, colors[placed % colors.length]);
    mover.position.set(-ctx.gs.halfW, baseY + (placed + 0.5) * H, 0);
    phase = Math.random() > 0.5 ? 0 : Math.PI;
    ctx.gs.level.add(mover);
  };

  return {
    title: '¡APILA!',
    hint: `toca en el momento justo para apilar ${need} capas del pastel`,
    keysHint: 'espacio o clic en el momento justo',
    duration: 16,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      baseY = -c.gs.halfH + 1.1;
      const plate = withOutline(new THREE.Mesh(new THREE.CylinderGeometry(1.7, 1.7, 0.12, 40), toon('#fffaf2')), 0.015);
      plate.position.y = baseY - 0.06;
      plate.scale.z = 0.45;
      c.gs.level.add(plate);
      c.hero.position.set(c.gs.halfW - 1.1, baseY, 0.5);
      c.hero.scale.setScalar(1);
      c.gs.level.add(c.hero);
      c.setStatus(`0/${need}`);
      nextMover();
    },
    down() {
      if (!mover || failAt || winAt) return;
      const m = mover;
      mover = null;
      const left = Math.max(m.position.x - topW / 2, topX - topW / 2);
      const right = Math.min(m.position.x + topW / 2, topX + topW / 2);
      const overlap = right - left;
      if (overlap <= 0.08) {
        // se fue completa: cae y se pierde
        gsap.to(m.position, { y: m.position.y - 8, duration: 1, ease: 'power2.in' });
        gsap.to(m.rotation, { z: m.position.x > topX ? -2 : 2, duration: 1 });
        failAt = elapsed + 0.7;
        return;
      }
      // la parte que sobresale se corta y cae girando
      const cutW = topW - overlap;
      const color = colors[placed % colors.length];
      ctx.gs.level.remove(m);
      const piece = layer(overlap, color);
      piece.position.set((left + right) / 2, m.position.y, 0);
      ctx.gs.level.add(piece);
      squash(piece, 1);
      if (cutW > 0.05) {
        const side = m.position.x > topX ? 1 : -1;
        const cut = layer(cutW, color);
        cut.position.set(side > 0 ? right + cutW / 2 : left - cutW / 2, m.position.y, 0);
        ctx.gs.level.add(cut);
        gsap.to(cut.position, { y: cut.position.y - 8, x: cut.position.x + side * 1.2, duration: 1.1, ease: 'power2.in' });
        gsap.to(cut.rotation, { z: -side * 2.5, duration: 1.1 });
      }
      topX = (left + right) / 2;
      topW = overlap;
      placed++;
      ctx.setStatus(`${placed}/${need}`);
      ctx.sound.pop();
      speed *= 1.18;
      if (placed >= need) {
        // ¡pastel listo! el muñequito salta a la cima
        const hero = ctx.hero;
        gsap.to(hero.position, { x: topX, duration: 0.5, ease: 'power1.inOut' });
        gsap.to(hero.position, { y: baseY + need * H + 0.9, duration: 0.25, ease: 'power2.out', yoyo: false });
        gsap.to(hero.position, { y: baseY + need * H, duration: 0.25, delay: 0.25, ease: 'power2.in' });
        ctx.gs.confetti.burst(new THREE.Vector3(topX, baseY + need * H, 0), 120, 0.8);
        winAt = elapsed + 0.9;
        return;
      }
      nextMover();
    },
    update(dt) {
      elapsed += dt;
      if (mover) {
        phase += dt * speed;
        mover.position.x = Math.sin(phase) * (ctx.gs.halfW - topW / 2 - 0.2);
      }
      if (failAt && elapsed >= failAt) return 'lose';
      if (winAt && elapsed >= winAt) return 'win';
      return null;
    },
  };
}
