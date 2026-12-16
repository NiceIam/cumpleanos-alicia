import * as THREE from 'three';
import gsap from 'gsap';
import type { MicroGame, MicroCtx, Outcome } from './microgames';
import { PALETTE, toon, withOutline } from '../scenes/toon';
import { COLORS, pick, rand, squash, hop, shake, gift, button3D, candle, roundCake, sphere, box, star3D, text3D, choiceKey, keepInView } from './kit';

const clamp = THREE.MathUtils.clamp;

// ───────────────────────── 4 · ¡ESQUIVA! ─────────────────────────

export function dodge(): MicroGame {
  let ctx: MicroCtx;
  let targetX = 0;
  let spawn = 0.6;
  let hit = false;
  const rocks: { obj: THREE.Mesh; vy: number; r: number }[] = [];
  const S = 1.2;
  return {
    title: '¡ESQUIVA!',
    hint: 'mueve a tu muñequito para que no le caiga ninguna piedrita',
    keysHint: '← → o el mouse para moverte',
    duration: 8,
    onTimeUp: 'win',
    start(c) {
      ctx = c;
      c.hero.position.set(0, -c.gs.halfH + 0.3, 0);
      c.hero.scale.setScalar(S);
      c.gs.level.add(c.hero);
      c.setStatus('¡aguanta!');
    },
    down: (p) => void (targetX = p.x),
    move: (p) => void (targetX = p.x),
    update(dt) {
      const { gs, hero } = ctx;
      if (hit) return 'lose';
      targetX = clamp(targetX, -gs.halfW + 0.7, gs.halfW - 0.7);
      const dx = targetX - hero.position.x;
      hero.position.x += dx * Math.min(1, dt * 12);
      hero.rotation.z = clamp(-dx * 0.15, -0.35, 0.35);
      spawn -= dt;
      if (spawn <= 0) {
        spawn = 0.42;
        const r = rand(0.22, 0.4);
        const obj = sphere('#9d8f9c', r);
        obj.scale.set(1, 0.85, 1);
        obj.position.set(rand(-gs.halfW + 0.5, gs.halfW - 0.5), gs.halfH + 0.6, 0);
        gs.level.add(obj);
        rocks.push({ obj, vy: rand(4, 6.2), r });
      }
      const hc = new THREE.Vector3(hero.position.x, hero.position.y + 0.55 * S, 0);
      for (let i = rocks.length - 1; i >= 0; i--) {
        const k = rocks[i];
        k.obj.position.y -= k.vy * dt;
        k.obj.rotation.z += dt * 3;
        if (k.obj.position.distanceTo(hc) < k.r + 0.45 * S) {
          hit = true;
          shake(hero);
          ctx.sound.pop();
        } else if (k.obj.position.y < -gs.halfH - 1) {
          gs.level.remove(k.obj);
          rocks.splice(i, 1);
        }
      }
      return null;
    },
  };
}

// ───────────────────────── 5 · ¿DÓNDE QUEDÓ? ─────────────────────────

export function shellGame(): MicroGame {
  let ctx: MicroCtx;
  let ready = false;
  let result: Outcome = null;
  const boxes: { obj: THREE.Group; hero: boolean }[] = [];
  const Y = -1;
  return {
    title: '¿DÓNDE QUEDÓ?',
    hint: 'tu muñequito se esconde en un regalo: síguelo con la mirada y tócalo',
    keysHint: 'teclas 1 · 2 · 3 (o flechas) o clic en el regalo',
    duration: 14,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      const gap = Math.min(2.4, c.gs.halfW * 0.6);
      const xs = [-gap, 0, gap];
      const secret = Math.floor(Math.random() * 3);
      // los tres regalos idénticos: si cambian de color, se sabe dónde quedó sin seguirlo
      const color = pick([PALETTE.sky, PALETTE.lilac, PALETTE.mint]);
      xs.forEach((x, i) => {
        const obj = gift(color, PALETTE.pink, 1.25);
        obj.position.set(x, Y + (i === secret ? 1.8 : 0), 0);
        c.gs.level.add(obj);
        boxes.push({ obj, hero: i === secret });
      });
      c.hero.position.set(xs[secret], Y, 0);
      c.hero.scale.setScalar(0.9);
      c.gs.level.add(c.hero);
      c.setStatus('¡mira bien!');

      // se esconde, y empiezan a revolverse
      const tl = gsap.timeline({ delay: 0.9 });
      tl.to(boxes[secret].obj.position, { y: Y, duration: 0.35, ease: 'bounce.out' }).call(() => void (c.hero.visible = false));
      const swaps = 6;
      for (let s = 0; s < swaps; s++) {
        const a = Math.floor(Math.random() * 3);
        const b = (a + 1 + Math.floor(Math.random() * 2)) % 3;
        const dur = 0.42 - s * 0.025;
        tl.call(() => {
          const A = boxes[a].obj.position;
          const B = boxes[b].obj.position;
          const ax = A.x;
          const bx = B.x;
          gsap.to(A, { x: bx, duration: dur, ease: 'power1.inOut' });
          gsap.to(B, { x: ax, duration: dur, ease: 'power1.inOut' });
          gsap.to(A, { z: 0.9, duration: dur / 2, yoyo: true, repeat: 1 });
          gsap.to(B, { z: -0.9, duration: dur / 2, yoyo: true, repeat: 1 });
          ctx.sound.tick();
        }).to({}, { duration: dur + 0.05 });
      }
      tl.call(() => {
        ready = true;
        c.setStatus('¿dónde está?');
      });
    },
    key(code) {
      const i = choiceKey(code, 3);
      if (i < 0) return false;
      const b = [...boxes].sort((a, z) => a.obj.position.x - z.obj.position.x)[i];
      this.down?.(new THREE.Vector3(b.obj.position.x, Y + 0.5, 0));
      return true;
    },
    down(p) {
      if (!ready || result) return;
      const chosen = boxes.find((b) => Math.abs(p.x - b.obj.position.x) < 0.85 && p.y > Y - 0.3 && p.y < Y + 1.6);
      if (!chosen) return;
      ready = false;
      const hero = ctx.hero;
      const real = boxes.find((b) => b.hero)!;
      hero.position.x = real.obj.position.x;
      hero.visible = true;
      gsap.to(chosen.obj.position, { y: Y + 1.8, duration: 0.3, ease: 'power2.out' });
      if (chosen.hero) {
        hop(hero, 0.5);
        ctx.sound.chime();
        ctx.gs.confetti.burst(new THREE.Vector3(hero.position.x, Y + 1, 0), 80, 0.6);
      } else {
        shake(chosen.obj);
        gsap.to(real.obj.position, { y: Y + 1.8, duration: 0.3, delay: 0.3 });
      }
      setTimeout(() => (result = chosen.hero ? 'win' : 'lose'), 900);
    },
    update: () => result,
  };
}

// ───────────────────────── 6 · ¡SALTA! ─────────────────────────

export function runner(): MicroGame {
  let ctx: MicroCtx;
  let vy = 0;
  let groundY = 0;
  let spawn = 0.8;
  let hit = false;
  const obs: THREE.Group[] = [];
  const speed = 5.5;
  return {
    title: '¡SALTA!',
    hint: 'toca la pantalla para saltar los regalos',
    keysHint: 'espacio o ↑ para saltar',
    duration: 8,
    onTimeUp: 'win',
    start(c) {
      ctx = c;
      groundY = -c.gs.halfH + 1.2;
      const floor = box(PALETTE.mint, c.gs.halfW * 2 + 2, 0.3, 1.4, 0.1);
      floor.position.set(0, groundY - 0.15, 0);
      c.gs.level.add(floor);
      c.hero.position.set(-c.gs.halfW + 2, groundY, 0);
      c.hero.scale.setScalar(1);
      c.hero.rotation.y = 0.6;
      c.gs.level.add(c.hero);
      c.setStatus('¡corre!');
    },
    key(code) {
      if (code !== 'ArrowUp' && code !== 'KeyW') return false;
      this.down?.(new THREE.Vector3());
      return true;
    },
    down() {
      if (ctx.hero.position.y <= groundY + 0.01 && !hit) {
        vy = 9.5;
        ctx.sound.tick();
      }
    },
    update(dt, t) {
      const { gs, hero } = ctx;
      if (hit) return 'lose';
      vy -= 28 * dt;
      hero.position.y = Math.max(groundY, hero.position.y + vy * dt);
      if (hero.position.y === groundY) {
        vy = 0;
        hero.rotation.z = Math.sin(t * 18) * 0.08; // trotecito
      }
      spawn -= dt;
      if (spawn <= 0) {
        spawn = rand(1.05, 1.7);
        const size = rand(0.55, 0.75);
        const g = gift(pick(COLORS), PALETTE.butter, size);
        g.userData.size = size;
        g.position.set(gs.halfW + 1, groundY, 0);
        gs.level.add(g);
        obs.push(g);
      }
      for (let i = obs.length - 1; i >= 0; i--) {
        const o = obs[i];
        o.position.x -= speed * dt;
        // choque si se cruzan en x y los pies del muñequito están por debajo de la tapa del regalo
        const s = o.userData.size as number;
        const top = groundY + 0.75 * s;
        if (Math.abs(o.position.x - hero.position.x) < 0.3 + 0.45 * s && hero.position.y < top - 0.08) {
          hit = true;
          shake(hero);
          ctx.sound.pop();
        }
        if (o.position.x < -gs.halfW - 1.5) {
          gs.level.remove(o);
          obs.splice(i, 1);
        }
      }
      return null;
    },
  };
}

// ───────────────────────── 7 · ¡RÓMPELA! (piñata) ─────────────────────────

export function pinata(): MicroGame {
  let ctx: MicroCtx;
  const need = 12;
  let hits = 0;
  let broken = false;
  let winAt = 0;
  let elapsed = 0;
  const pivot = new THREE.Group();
  const L = 2.4;
  let star: THREE.Mesh;
  const candies: { obj: THREE.Mesh; v: THREE.Vector3 }[] = [];
  return {
    title: '¡RÓMPELA!',
    hint: `toca la piñata ${need} veces hasta romperla`,
    keysHint: 'espacio o clic en la piñata',
    duration: 8,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      pivot.position.set(0, c.gs.halfH - 0.3, 0);
      const rope = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, L, 6), toon(PALETTE.ink));
      rope.position.y = -L / 2;
      pivot.add(rope);
      star = star3D(PALETTE.pink, 0.75);
      star.position.y = -L - 0.6;
      pivot.add(star);
      c.gs.level.add(pivot);
      c.hero.position.set(c.gs.halfW * 0.55, -c.gs.halfH + 0.3, 0.5);
      c.hero.scale.setScalar(1.1);
      c.gs.level.add(c.hero);
      c.setStatus(`0/${need}`);
    },
    key(code) {
      if (code !== 'Space' && code !== 'Enter') return false;
      if (!broken) this.down?.(star.getWorldPosition(new THREE.Vector3()).setZ(0));
      return true;
    },
    down(p) {
      if (broken) return;
      const sp = star.getWorldPosition(new THREE.Vector3());
      if (p.distanceTo(new THREE.Vector3(sp.x, sp.y, 0)) > 1.05) return;
      hits++;
      ctx.setStatus(`${hits}/${need}`);
      ctx.sound.pop();
      squash(star, 1);
      gsap.fromTo(star.rotation, { z: 0.5 }, { z: 0, duration: 0.4, ease: 'elastic.out(1.2, 0.3)' });
      ctx.gs.confetti.burst(sp.clone(), 12, 0.35);
      if (hits >= need) {
        broken = true;
        pivot.remove(star);
        // ¡se rompe! llueven dulces
        for (let i = 0; i < 22; i++) {
          const candy = sphere(pick(COLORS), rand(0.1, 0.18));
          candy.position.copy(sp);
          ctx.gs.level.add(candy);
          candies.push({ obj: candy, v: new THREE.Vector3(rand(-4, 4), rand(2, 7), 0) });
        }
        ctx.gs.confetti.burst(sp.clone(), 160, 0.9);
        ctx.sound.chime();
        hop(ctx.hero, 0.8);
        winAt = elapsed + 1.1;
      }
    },
    update(dt, t) {
      elapsed += dt;
      pivot.rotation.z = Math.sin(t * 2.4) * 0.55;
      for (const c of candies) {
        c.v.y -= 12 * dt;
        c.obj.position.addScaledVector(c.v, dt);
      }
      return winAt && elapsed >= winAt ? 'win' : null;
    },
  };
}

// ───────────────────────── 8 · ¡TECLAS! ─────────────────────────

/**
 * Cuatro carriles, teclas oscuras que bajan: hay que tocarlas antes de que se escapen.
 * Cada acierto toca la siguiente nota de "Feliz cumpleaños", así que completar el reto
 * es tocar la canción entera.
 */
export function rhythm(): MicroGame {
  let ctx: MicroCtx;
  const LANES = 4;
  const maxMisses = 2;
  let need = 25; // se ajusta al largo de la melodía en start()
  let spawned = 0;
  let hits = 0;
  let misses = 0;
  let travelled = 0; // distancia recorrida desde la última tecla creada
  let lastLane = -1;
  let W = 0; // ancho total de los carriles
  let lw = 0; // ancho de un carril
  let th = 0; // alto de una tecla
  let speed = 0;
  let bg: THREE.Mesh;
  const tiles: { obj: THREE.Mesh; lane: number; done: boolean }[] = [];
  const laneX = (lane: number) => -W / 2 + lw * (lane + 0.5);
  const status = () => ctx.setStatus(`♪ ${hits}/${need} · fallos ${misses}/${maxMisses}`);

  function spawn(y: number) {
    // nunca dos seguidas en el mismo carril: obliga a mover la mano
    let lane = Math.floor(Math.random() * LANES);
    if (lane === lastLane) lane = (lane + 1 + Math.floor(Math.random() * (LANES - 1))) % LANES;
    lastLane = lane;
    const obj = box(PALETTE.ink, lw * 0.9, th * 0.94, 0.35, 0.08);
    obj.position.set(laneX(lane), y, 0);
    ctx.gs.level.add(obj);
    tiles.push({ obj, lane, done: false });
    spawned++;
  }

  /** Tocar un carril. Con `y` (dedo o mouse) vale la tecla bajo ese punto; sin `y` (teclado), la más baja visible. */
  function press(lane: number, y?: number) {
    const t = tiles
      .filter((x) => !x.done && x.lane === lane)
      .filter((x) => (y === undefined ? x.obj.position.y - th / 2 < ctx.gs.halfH : Math.abs(y - x.obj.position.y) < th * 0.5 + 0.35))
      .sort((a, z) => a.obj.position.y - z.obj.position.y)[0];
    if (t) {
      t.done = true;
      ctx.sound.melodyNote(hits);
      hits++;
      const m = t.obj.material as THREE.MeshToonMaterial;
      m.color.set(pick([PALETTE.mint, PALETTE.sky, PALETTE.butter, PALETTE.pink]));
      gsap.to(t.obj.scale, { x: 0.82, y: 0.82, duration: 0.08, yoyo: true, repeat: 1 });
      if (hits % 5 === 0) ctx.gs.confetti.burst(t.obj.position.clone(), 18, 0.35);
      // squash con escala fija: con toques rápidos no se acumula (un hop sí lo haría flotar)
      if (ctx.hero.parent) squash(ctx.hero, 1.1);
    } else {
      misses++;
      ctx.sound.pop();
      flashMiss(laneX(lane), y ?? -ctx.gs.halfH + th * 0.6);
    }
    status();
  }

  function flashMiss(x: number, y: number) {
    const f = box(PALETTE.rose, lw * 0.9, th * 0.94, 0.2, 0.08);
    f.position.set(x, y, -0.05);
    ctx.gs.level.add(f);
    gsap.to(f.scale, { x: 0.6, y: 0.6, duration: 0.35, ease: 'power2.in', onComplete: () => void ctx.gs.level.remove(f) });
  }

  return {
    title: '¡TECLAS!',
    hint: 'toca las teclas oscuras antes de que se escapen: cada una es una nota de la canción',
    keysHint: 'D F J K o las flechas: una tecla por carril',
    duration: 24,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      const { halfW, halfH } = c.gs;
      need = c.sound.melodyLength;
      W = Math.min(halfW * 2 * 0.86, 7.2);
      lw = W / LANES;
      th = (halfH * 2) / 4.4;
      speed = th * 1.6;

      // fondo: un teclado crema con líneas entre carriles
      bg = box(PALETTE.vanilla, W + 0.2, halfH * 2 + 2, 0.1, 0.05);
      bg.position.set(0, 0, -0.4);
      c.gs.level.add(bg);
      for (let k = 1; k < LANES; k++) {
        const line = box(PALETTE.pink, 0.04, halfH * 2 + 2, 0.05, 0.01);
        line.position.set(-W / 2 + lw * k, 0, -0.3);
        c.gs.level.add(line);
      }

      // el muñequito mira desde un costado si hay espacio
      if (halfW - W / 2 > 1.1) {
        c.hero.position.set(W / 2 + (halfW - W / 2) / 2, -halfH + 0.4, 0);
        c.hero.scale.setScalar(1.1);
        c.gs.level.add(c.hero);
      }

      // arranca con dos teclas ya en camino
      spawn(halfH + th * 0.5);
      spawn(halfH + th * 1.55);
      travelled = 0;
      status();
    },
    key(code) {
      const lane = ({ KeyD: 0, KeyF: 1, KeyJ: 2, KeyK: 3 } as Record<string, number>)[code] ?? choiceKey(code, LANES);
      if (lane < 0) return false;
      press(lane);
      return true;
    },
    down(p) {
      if (Math.abs(p.x) > W / 2) return; // fuera del teclado no cuenta
      press(Math.min(LANES - 1, Math.floor((p.x + W / 2) / lw)), p.y);
    },
    update(dt) {
      const { gs } = ctx;
      if (misses > maxMisses) return 'lose';
      // acelera poco a poco: lento al principio, ágil al final
      const v = speed * (1 + (hits / need) * 0.7);
      const dy = v * dt;
      travelled += dy;
      if (spawned < need && travelled >= th * 1.05) {
        travelled -= th * 1.05;
        spawn(gs.halfH + th * 0.5 + travelled);
      }
      for (let i = tiles.length - 1; i >= 0; i--) {
        const t = tiles[i];
        t.obj.position.y -= dy;
        if (t.obj.position.y < -gs.halfH - th * 0.6) {
          if (!t.done) {
            misses++;
            ctx.sound.pop();
            gsap.fromTo(bg.position, { x: -0.12 }, { x: 0, duration: 0.3, ease: 'elastic.out(1, 0.3)' });
            status();
          }
          gs.level.remove(t.obj);
          tiles.splice(i, 1);
        }
      }
      return hits >= need ? 'win' : null;
    },
  };
}

// ───────────────────────── 9 · ¡PESCA! (máquina de garra) ─────────────────────────

export function claw(): MicroGame {
  let ctx: MicroCtx;
  let state: 'move' | 'drop' | 'up' | 'won' = 'move';
  let phase = 0;
  let topY = 0;
  let prizeY = 0;
  let done = false;
  const head = new THREE.Group();
  let rod: THREE.Mesh;
  let prize: THREE.Group;
  const prongs: THREE.Mesh[] = [];
  return {
    title: '¡PESCA!',
    hint: 'toca para bajar la garra justo encima del regalo',
    keysHint: 'espacio para bajar la garra',
    duration: 14,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      topY = c.gs.halfH - 0.6;
      prizeY = -c.gs.halfH + 0.9;
      rod = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1, 8), toon('#c9c3cf'));
      c.gs.level.add(rod);
      head.add(box('#c9c3cf', 0.7, 0.3, 0.5, 0.08));
      for (const side of [-1, 1]) {
        const p = box(PALETTE.lilac, 0.12, 0.7, 0.12, 0.05);
        p.geometry.translate(0, -0.35, 0);
        p.position.set(side * 0.28, -0.1, 0);
        p.rotation.z = side * 0.45;
        head.add(p);
        prongs.push(p);
      }
      head.position.set(0, topY, 0);
      c.gs.level.add(head);
      prize = gift(PALETTE.pink, PALETTE.butter, 0.75);
      prize.position.set(rand(-c.gs.halfW + 1.5, c.gs.halfW - 1.5), prizeY - 0.35, 0);
      c.gs.level.add(prize);
      c.hero.position.set(-c.gs.halfW + 1, prizeY - 0.35, 0.6);
      c.hero.scale.setScalar(1);
      c.gs.level.add(c.hero);
      c.setStatus('¡apunta!');
    },
    down() {
      if (state !== 'move') return;
      state = 'drop';
      ctx.sound.tick();
      const caught = Math.abs(head.position.x - prize.position.x) < 0.45;
      gsap.timeline()
        .to(head.position, { y: prizeY + 0.65, duration: 0.7, ease: 'power1.in' })
        .to(prongs.map((p) => p.rotation), { z: (i: number) => (i ? 0.08 : -0.08), duration: 0.2 })
        .call(() => {
          state = 'up';
          if (caught) {
            head.attach(prize);
            ctx.sound.chime();
          } else {
            shake(head);
            ctx.sound.pop();
          }
        })
        .to(head.position, { y: topY, duration: 0.7, ease: 'power1.out', delay: 0.2 })
        .call(() => {
          if (caught) {
            state = 'won';
            ctx.gs.confetti.burst(head.position.clone(), 100, 0.7);
            hop(ctx.hero, 0.7);
            setTimeout(() => (done = true), 700);
          } else {
            state = 'move';
            prongs.forEach((p, i) => (p.rotation.z = i ? 0.45 : -0.45));
          }
        });
    },
    update(dt) {
      if (state === 'move') {
        phase += dt * 1.4;
        head.position.x = Math.sin(phase) * (ctx.gs.halfW - 1.2);
      }
      rod.position.set(head.position.x, (ctx.gs.halfH + 0.5 + head.position.y) / 2, 0);
      rod.scale.y = Math.max(0.01, ctx.gs.halfH + 0.5 - head.position.y);
      return done ? 'win' : null;
    },
  };
}

// ───────────────────────── 10 · ¡CUENTA! ─────────────────────────

export function countCandles(): MicroGame {
  let ctx: MicroCtx;
  let result: Outcome = null;
  let ready = false;
  const n = 4 + Math.floor(Math.random() * 6);
  const cake = new THREE.Group();
  const options: { obj: THREE.Group; value: number }[] = [];
  return {
    title: '¡CUENTA!',
    hint: '¿cuántas velas tiene el pastel? toca la respuesta',
    keysHint: 'teclas 1 · 2 · 3 (o flechas) o clic en la respuesta',
    duration: 10,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      cake.add(roundCake(1.3));
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const k = candle(pick(COLORS), rand(0.5, 0.75));
        k.position.set(Math.cos(a) * 0.85, 0.92, Math.sin(a) * 0.85);
        cake.add(k);
      }
      cake.position.set(0, -0.6, 0);
      cake.rotation.x = 0.35;
      c.gs.level.add(cake);
      // al lado del pastel y a su altura: abajo tapaba la respuesta de la izquierda
      c.hero.position.set(Math.min(c.gs.halfW - 0.8, 2.3), -0.9, 0);
      c.hero.scale.setScalar(0.9);
      c.hero.rotation.y = -0.5;
      c.gs.level.add(c.hero);
      keepInView(c.hero, c.gs.halfW, c.gs.halfH);

      const values = new Set([n]);
      while (values.size < 3) values.add(Math.max(1, n + pick([-2, -1, 1, 2])));
      const list = [...values].sort(() => Math.random() - 0.5);
      list.forEach((v, i) => {
        const b = button3D(String(v), [PALETTE.pink, PALETTE.sky, PALETTE.mint][i]);
        b.position.set((i - 1) * 1.6, -c.gs.halfH + 0.9, 0.5);
        b.scale.setScalar(0.001);
        c.gs.level.add(b);
        options.push({ obj: b, value: v });
        gsap.to(b.scale, { x: 1, y: 1, z: 1, duration: 0.6, delay: 1.4 + i * 0.1, ease: 'elastic.out(1, 0.5)', onComplete: () => void (ready = true) });
      });
    },
    key(code) {
      const i = choiceKey(code, options.length);
      if (i < 0) return false;
      const o = [...options].sort((a, z) => a.obj.position.x - z.obj.position.x)[i];
      this.down?.(o.obj.position.clone());
      return true;
    },
    down(p) {
      if (!ready || result) return;
      const o = options.find((b) => Math.abs(p.x - b.obj.position.x) < 0.65 && Math.abs(p.y - b.obj.position.y) < 0.5);
      if (!o) return;
      ready = false;
      squash(o.obj, 1);
      if (o.value === n) {
        ctx.sound.chime();
        hop(ctx.hero, 0.6);
        ctx.gs.confetti.burst(o.obj.position.clone(), 80, 0.6);
      } else {
        shake(o.obj);
        ctx.sound.pop();
      }
      setTimeout(() => (result = o.value === n ? 'win' : 'lose'), 700);
    },
    update(_dt, t) {
      cake.rotation.y = t * 0.6;
      return result;
    },
  };
}

// ───────────────────────── 11 · ¡PAREJAS! ─────────────────────────

export function pairs(): MicroGame {
  let ctx: MicroCtx;
  const tiles: { obj: THREE.Group; kind: number; open: boolean; done: boolean }[] = [];
  let busy = false;
  let matched = 0;
  const kinds = [
    () => star3D(PALETTE.butter, 0.3),
    () => sphere(PALETTE.rose, 0.26),
    () => text3D('21', 0.3, PALETTE.sky),
  ];
  const flip = (t: (typeof tiles)[number], open: boolean) => {
    t.open = open;
    gsap.to(t.obj.rotation, { y: open ? Math.PI : 0, duration: 0.3, ease: 'power2.out' });
  };
  return {
    title: '¡PAREJAS!',
    hint: 'voltea las cartas y encuentra las 3 parejas',
    keysHint: 'clic en las cartas',
    duration: 22,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      const deck = [0, 0, 1, 1, 2, 2].sort(() => Math.random() - 0.5);
      const portrait = c.gs.halfW < c.gs.halfH;
      const cols = portrait ? 2 : 3;
      deck.forEach((kind, i) => {
        const g = new THREE.Group();
        const back = box(PALETTE.lilac, 1.15, 1.45, 0.16, 0.12);
        g.add(back);
        const q = text3D('?', 0.5, '#ffffff');
        q.position.z = 0.12;
        g.add(q);
        const face = box('#fffaf0', 1.05, 1.35, 0.02, 0.1);
        face.position.z = -0.09;
        g.add(face);
        const icon = kinds[kind]();
        icon.position.z = -0.25;
        icon.rotation.y = Math.PI;
        g.add(icon);
        const col = i % cols;
        const row = Math.floor(i / cols);
        const rows = Math.ceil(deck.length / cols);
        g.position.set((col - (cols - 1) / 2) * 1.5, ((rows - 1) / 2 - row) * 1.8 + 0.3, 0);
        c.gs.level.add(g);
        tiles.push({ obj: g, kind, open: false, done: false });
      });
      c.hero.position.set(c.gs.halfW - 1.1, -c.gs.halfH + 0.3, 0.6);
      c.hero.scale.setScalar(1);
      c.gs.level.add(c.hero);
      c.setStatus('0/3');
    },
    down(p) {
      if (busy) return;
      const t = tiles.find((k) => !k.open && !k.done && Math.abs(p.x - k.obj.position.x) < 0.6 && Math.abs(p.y - k.obj.position.y) < 0.75);
      if (!t) return;
      flip(t, true);
      ctx.sound.tick();
      const open = tiles.filter((k) => k.open && !k.done);
      if (open.length < 2) return;
      busy = true;
      const [a, b] = open;
      setTimeout(() => {
        if (a.kind === b.kind) {
          a.done = b.done = true;
          matched++;
          ctx.setStatus(`${matched}/3`);
          ctx.sound.chime();
          squash(a.obj, 1);
          squash(b.obj, 1);
          hop(ctx.hero, 0.4);
        } else {
          flip(a, false);
          flip(b, false);
          ctx.sound.pop();
        }
        busy = false;
      }, 550);
    },
    update: () => (matched >= 3 ? 'win' : null),
  };
}

// ───────────────────────── 12 · ¡EQUILIBRA! ─────────────────────────

export function balance(): MicroGame {
  let ctx: MicroCtx;
  let tilt = 0;
  let targetTilt = 0;
  let cakeX = 0;
  let cakeV = 0;
  let gust = 0;
  let gustT = 0.8;
  let fell = false;
  const plank = new THREE.Group();
  let cake: THREE.Group;
  const half = 1.7;
  return {
    title: '¡EQUILIBRA!',
    hint: 'mueve el dedo a los lados para inclinar la tabla: que el pastel no se caiga',
    keysHint: '← → o el mouse para inclinar',
    duration: 9,
    onTimeUp: 'win',
    start(c) {
      ctx = c;
      // cono redondo: una pirámide de 3 caras, en perspectiva, parecía estar al revés
      const base = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.45, 0.8, 24), toon(PALETTE.lilac)), 0.015);
      base.position.set(0, -1.6, 0);
      c.gs.level.add(base);
      plank.add(box(PALETTE.butter, half * 2 + 0.4, 0.16, 0.9, 0.06));
      cake = roundCake(0.42);
      cake.scale.setScalar(0.9);
      cake.position.y = 0.08; // apoyado sobre la tabla, no hundido en ella
      plank.add(cake);
      plank.position.set(0, -1.12, 0);
      c.gs.level.add(plank);
      c.hero.position.set(c.gs.halfW - 1.2, -c.gs.halfH + 0.3, 0.6);
      c.hero.scale.setScalar(1);
      c.gs.level.add(c.hero);
      c.setStatus('¡no lo dejes caer!');
    },
    down: (p) => void (targetTilt = clamp(-p.x / ctx.gs.halfW, -1, 1) * 0.45),
    move: (p) => void (targetTilt = clamp(-p.x / ctx.gs.halfW, -1, 1) * 0.45),
    update(dt) {
      if (fell) return cake.position.y < -6 ? 'lose' : null;
      tilt += (targetTilt - tilt) * Math.min(1, dt * 6);
      plank.rotation.z = tilt;
      // ráfagas de viento que empujan el pastel: hay que corregir con la tabla
      gustT -= dt;
      if (gustT <= 0) {
        gustT = rand(0.7, 1.4);
        gust = rand(-3.2, 3.2);
      }
      cakeV += (-Math.sin(tilt) * 9.5 + gust) * dt;
      cakeV *= 1 - 0.8 * dt;
      cakeX += cakeV * dt;
      cake.position.x = cakeX;
      if (Math.abs(cakeX) > half) {
        fell = true;
        ctx.sound.pop();
        shake(ctx.hero);
        const world = cake.getWorldPosition(new THREE.Vector3());
        ctx.gs.level.attach(cake);
        cake.position.copy(world);
        gsap.to(cake.position, { y: -8, x: world.x + Math.sign(cakeX) * 1.5, duration: 1, ease: 'power2.in' });
        gsap.to(cake.rotation, { z: -Math.sign(cakeX) * 2, duration: 1 });
      }
      return null;
    },
  };
}
