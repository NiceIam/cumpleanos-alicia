import * as THREE from 'three';
import gsap from 'gsap';
import type { MicroGame, MicroCtx, Outcome } from './microgames';
import { PALETTE, toon, withOutline } from '../scenes/toon';
import { COLORS, pick, rand, squash, hop, shake, gift, balloon, candle, sphere, box, star3D, cakeSlice, choiceKey } from './kit';

const clamp = THREE.MathUtils.clamp;

// ───────────────────────── 13 · ¡LANZA! (resortera) ─────────────────────────

export function slingshot(): MicroGame {
  let ctx: MicroCtx;
  const need = 2;
  let scored = 0;
  let origin = new THREE.Vector3();
  let aiming = false;
  const MAX_PULL = 3.2; // jalar más lejos no da más fuerza: así no hace falta salirse de la pantalla
  const dragStart = new THREE.Vector3();
  let aim = new THREE.Vector3();
  /** velocidad del tiro: el arrastre relativo (desde donde empezó), al revés, como una resortera */
  const shot = () => {
    const pull = dragStart.clone().sub(aim);
    if (pull.length() > MAX_PULL) pull.setLength(MAX_PULL);
    return pull.multiplyScalar(3.6);
  };
  let ball: { obj: THREE.Mesh; v: THREE.Vector3 } | null = null;
  let target: THREE.Group;
  const dots: THREE.Mesh[] = [];
  const G = 9;
  return {
    title: '¡LANZA!',
    hint: 'arrastra hacia atrás desde cualquier parte y suelta para meter el confeti en el regalo',
    keysHint: 'arrastra con el mouse, o mantén espacio, apunta con las flechas y suelta',
    duration: 14,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      // en vertical el regalo sube a una plataforma: el tiro usa la altura de la pantalla
      const portrait = c.gs.halfW < c.gs.halfH;
      // el muñequito en una torrecita, no pegado al piso: hay espacio para apuntar alrededor
      const heroY = portrait ? -c.gs.halfH * 0.35 : -c.gs.halfH + 1.6;
      const tower = box(PALETTE.pink, 1.3, heroY + c.gs.halfH + 0.5, 1, 0.08);
      tower.position.set(-c.gs.halfW + 1.5, (heroY - c.gs.halfH - 0.5) / 2, -0.2);
      c.gs.level.add(tower);
      c.hero.position.set(-c.gs.halfW + 1.5, heroY, 0);
      c.hero.scale.setScalar(1.1);
      c.hero.rotation.y = 0.5;
      c.gs.level.add(c.hero);
      origin = new THREE.Vector3(c.hero.position.x + 0.3, c.hero.position.y + 1.3, 0);
      target = gift(PALETTE.mint, PALETTE.pink, 1.1);
      target.position.set(c.gs.halfW - 1.3, portrait ? 0.5 : -c.gs.halfH + 0.4, 0);
      c.gs.level.add(target);
      if (portrait) {
        const shelf = box(PALETTE.lilac, 1.6, 0.25, 1, 0.08);
        shelf.position.set(target.position.x, 0.38, 0);
        c.gs.level.add(shelf);
        target.userData.shelf = shelf;
      }
      for (let i = 0; i < 12; i++) {
        const d = sphere('#ffffff', 0.06);
        d.visible = false;
        c.gs.level.add(d);
        dots.push(d);
      }
      c.setStatus(`0/${need}`);
    },
    down(p) {
      if (ball) return;
      // se puede empezar a arrastrar en cualquier parte de la pantalla
      aiming = true;
      dragStart.copy(p);
      aim.copy(p);
    },
    move(p) {
      if (!aiming) return;
      aim.copy(p);
      // trayectoria de puntitos: la resortera "dice" a dónde va
      const v = shot();
      dots.forEach((d, i) => {
        const tt = (i + 1) * 0.09;
        d.visible = true;
        d.position.set(origin.x + v.x * tt, origin.y + v.y * tt - 0.5 * G * tt * tt, 0);
      });
    },
    up() {
      if (!aiming) return;
      aiming = false;
      dots.forEach((d) => (d.visible = false));
      const v = shot();
      if (v.length() < 1.5) return; // un toque sin arrastrar no dispara
      const obj = sphere(pick(COLORS), 0.2);
      obj.position.copy(origin);
      ctx.gs.level.add(obj);
      ball = { obj, v };
      squash(ctx.hero);
      ctx.sound.tick();
    },
    update(dt) {
      const { gs } = ctx;
      if (ball) {
        ball.v.y -= G * dt;
        ball.obj.position.addScaledVector(ball.v, dt);
        const tp = target.position;
        const inBox = Math.abs(ball.obj.position.x - tp.x) < 0.65 && ball.obj.position.y < tp.y + 1.0 && ball.obj.position.y > tp.y + 0.3 && ball.v.y < 0;
        if (inBox) {
          gs.level.remove(ball.obj);
          ball = null;
          scored++;
          ctx.setStatus(`${scored}/${need}`);
          ctx.sound.chime();
          squash(target);
          gs.confetti.burst(new THREE.Vector3(tp.x, tp.y + 1, 0), 80, 0.6);
          // el regalo se mueve: el segundo tiro es otro reto
          if (scored < need) {
            const nx = rand(-0.5, gs.halfW - 1.2);
            gsap.to(target.position, { x: nx, duration: 0.6, ease: 'back.out(1.6)' });
            if (target.userData.shelf) gsap.to(target.userData.shelf.position, { x: nx, duration: 0.6, ease: 'back.out(1.6)' });
          }
        } else if (ball.obj.position.y < -gs.halfH - 1 || Math.abs(ball.obj.position.x) > gs.halfW + 1) {
          gs.level.remove(ball.obj);
          ball = null;
        }
      }
      return scored >= need ? 'win' : null;
    },
  };
}

// ───────────────────────── 14 · ¡LABERINTO! ─────────────────────────

export function maze(): MicroGame {
  let ctx: MicroCtx;
  let cols = 7;
  let rows = 5;
  const size = 1;
  // walls[c][r] = { r: pared derecha, b: pared abajo }
  let walls: { r: boolean; b: boolean }[][] = [];
  let pos = { c: 0, r: 0 };
  let goal = { c: 0, r: 0 };
  let moving = false;
  let reached = false;
  const origin = new THREE.Vector2();
  const cellPos = (c: number, r: number) => new THREE.Vector3(origin.x + c * size, origin.y - r * size, 0);

  const generate = () => {
    walls = Array.from({ length: cols }, () => Array.from({ length: rows }, () => ({ r: true, b: true })));
    const seen = new Set<string>();
    const stack = [{ c: 0, r: 0 }];
    seen.add('0,0');
    while (stack.length) {
      const cur = stack[stack.length - 1];
      const next = [
        { c: cur.c + 1, r: cur.r },
        { c: cur.c - 1, r: cur.r },
        { c: cur.c, r: cur.r + 1 },
        { c: cur.c, r: cur.r - 1 },
      ].filter((n) => n.c >= 0 && n.r >= 0 && n.c < cols && n.r < rows && !seen.has(`${n.c},${n.r}`));
      if (!next.length) {
        stack.pop();
        continue;
      }
      const n = pick(next);
      if (n.c > cur.c) walls[cur.c][cur.r].r = false;
      if (n.c < cur.c) walls[n.c][n.r].r = false;
      if (n.r > cur.r) walls[cur.c][cur.r].b = false;
      if (n.r < cur.r) walls[n.c][n.r].b = false;
      seen.add(`${n.c},${n.r}`);
      stack.push(n);
    }
  };

  const open = (c: number, r: number, dc: number, dr: number) => {
    const nc = c + dc;
    const nr = r + dr;
    if (nc < 0 || nr < 0 || nc >= cols || nr >= rows) return false;
    if (dc === 1) return !walls[c][r].r;
    if (dc === -1) return !walls[nc][nr].r;
    if (dr === 1) return !walls[c][r].b;
    return !walls[nc][nr].b;
  };

  return {
    title: '¡LABERINTO!',
    hint: 'toca hacia dónde quieres caminar y llega al pastelito',
    keysHint: 'flechas o W A S D para caminar',
    duration: 22,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      if (c.gs.halfW < c.gs.halfH) [cols, rows] = [5, 7];
      generate();
      origin.set(-((cols - 1) * size) / 2, ((rows - 1) * size) / 2 - 0.2);
      const wallMat = toon(PALETTE.lilac);
      const addWall = (x: number, y: number, w: number, h: number) => {
        const m = withOutline(new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.5), wallMat), 0.012);
        m.position.set(x, y, 0);
        c.gs.level.add(m);
      };
      const T = 0.12;
      const W = cols * size;
      const H = rows * size;
      addWall(origin.x - size / 2 + W / 2, origin.y + size / 2, W + T, T);
      addWall(origin.x - size / 2, origin.y + size / 2 - H / 2, T, H + T);
      for (let x = 0; x < cols; x++) {
        for (let y = 0; y < rows; y++) {
          const p = cellPos(x, y);
          if (walls[x][y].r) addWall(p.x + size / 2, p.y, T, size + T);
          if (walls[x][y].b) addWall(p.x, p.y - size / 2, size + T, T);
        }
      }
      goal = { c: cols - 1, r: rows - 1 };
      const g = cakeSlice();
      g.position.copy(cellPos(goal.c, goal.r)).add(new THREE.Vector3(0, -0.15, 0.3));
      g.scale.setScalar(1.1);
      c.gs.level.add(g);
      gsap.to(g.rotation, { y: Math.PI * 2, duration: 3, repeat: -1, ease: 'none' });
      c.hero.position.copy(cellPos(0, 0)).add(new THREE.Vector3(0, -0.35, 0.2));
      c.hero.scale.setScalar(0.6);
      c.gs.level.add(c.hero);
      c.setStatus('¡al pastelito!');
    },
    key(code) {
      const dir = ({ ArrowUp: [0, 1], KeyW: [0, 1], ArrowDown: [0, -1], KeyS: [0, -1], ArrowLeft: [-1, 0], KeyA: [-1, 0], ArrowRight: [1, 0], KeyD: [1, 0] } as Record<string, number[]>)[code];
      if (!dir) return false;
      this.down?.(cellPos(pos.c, pos.r).add(new THREE.Vector3(dir[0], dir[1], 0)));
      return true;
    },
    down(p) {
      if (moving || reached) return;
      const here = cellPos(pos.c, pos.r);
      const dx = p.x - here.x;
      const dy = p.y - here.y;
      const [dc, dr] = Math.abs(dx) > Math.abs(dy) ? [Math.sign(dx), 0] : [0, -Math.sign(dy)];
      if (!open(pos.c, pos.r, dc, dr)) {
        shake(ctx.hero);
        return;
      }
      pos = { c: pos.c + dc, r: pos.r + dr };
      moving = true;
      const to = cellPos(pos.c, pos.r).add(new THREE.Vector3(0, -0.35, 0.2));
      ctx.hero.rotation.y = dc ? dc * 0.9 : 0;
      ctx.sound.tick();
      gsap.to(ctx.hero.position, {
        x: to.x,
        y: to.y,
        duration: 0.16,
        ease: 'power1.inOut',
        onComplete: () => {
          moving = false;
          if (pos.c === goal.c && pos.r === goal.r) {
            reached = true;
            ctx.sound.chime();
            hop(ctx.hero, 0.4);
            ctx.gs.confetti.burst(to.clone(), 80, 0.6);
          }
        },
      });
    },
    update: () => (reached && !moving ? 'win' : null),
  };
}

// ───────────────────────── 15 · ¡INFLA! ─────────────────────────

export function inflate(): MicroGame {
  let ctx: MicroCtx;
  let holding = false;
  let size = 0.35;
  let popped = false;
  let result: Outcome = null;
  const minR = 1.15;
  const maxR = 1.45;
  const popR = 1.75;
  let ball: THREE.Group;
  const center = new THREE.Vector3(0, 0.6, 0);
  return {
    title: '¡INFLA!',
    hint: 'mantén presionado para inflar el globo y suelta cuando quede entre los dos aros',
    keysHint: 'mantén espacio (o el clic) y suelta a tiempo',
    duration: 10,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      for (const [r, col] of [[minR, PALETTE.mint], [maxR, PALETTE.rose]] as const) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.035, 8, 64), new THREE.MeshBasicMaterial({ color: col }));
        ring.position.copy(center);
        ring.position.z = -0.6;
        c.gs.level.add(ring);
      }
      ball = balloon(PALETTE.pink);
      ball.position.copy(center);
      c.gs.level.add(ball);
      c.hero.position.set(0, -c.gs.halfH + 0.3, 0.6);
      c.hero.scale.setScalar(1.1);
      c.gs.level.add(c.hero);
      c.setStatus('entre el aro verde y el rosado');
    },
    down() {
      if (!popped && !result) holding = true;
    },
    up() {
      if (!holding) return;
      holding = false;
      if (size >= minR && size <= maxR) {
        ctx.sound.chime();
        hop(ctx.hero, 0.6);
        ctx.gs.confetti.burst(center.clone(), 90, 0.6);
        setTimeout(() => (result = 'win'), 600);
        result = null;
        popped = true; // bloquea más gestos
      }
    },
    update(dt, t) {
      if (holding && !popped) {
        size += dt * 0.55;
        if (Math.floor(t * 8) % 2 === 0) ctx.hero.scale.y = 1.1 * (1 + Math.sin(t * 30) * 0.03);
        if (size > popR) {
          popped = true;
          holding = false;
          ctx.gs.level.remove(ball);
          ctx.gs.confetti.burst(center.clone(), 120, 0.9);
          ctx.sound.pop();
          shake(ctx.hero);
          setTimeout(() => (result = 'lose'), 700);
        }
      }
      // el globo es radio 0.45 a escala 1: escala = tamaño / 0.45
      ball?.scale.setScalar(size / 0.45);
      ball.position.y = center.y + Math.sin(t * 2) * 0.05;
      return result;
    },
  };
}

// ───────────────────────── 16 · ¡CORTA! ─────────────────────────

export function slice(): MicroGame {
  let ctx: MicroCtx;
  const need = 6;
  let cut = 0;
  let spawn = 0.2;
  let last: THREE.Vector3 | null = null;
  const fruits: { obj: THREE.Group; v: THREE.Vector3; r: number }[] = [];
  const halves: { obj: THREE.Object3D; v: THREE.Vector3; spin: number }[] = [];
  const strawberry = () => {
    const g = new THREE.Group();
    const body = withOutline(new THREE.Mesh(new THREE.SphereGeometry(0.32, 18, 14), toon(PALETTE.rose)), 0.016);
    body.scale.set(1, 1.15, 1);
    g.add(body);
    const leaf = withOutline(new THREE.Mesh(new THREE.ConeGeometry(0.2, 0.14, 6), toon('#7cc98a')), 0.012);
    leaf.position.y = 0.36;
    leaf.rotation.x = Math.PI;
    g.add(leaf);
    for (let i = 0; i < 6; i++) {
      const seed = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 4), toon(PALETTE.butter));
      const a = i * 1.7;
      seed.position.set(Math.cos(a) * 0.22, rand(-0.2, 0.15), 0.24);
      g.add(seed);
    }
    return g;
  };
  // ¿el segmento a→b pasa a menos de r del punto c?
  const segHit = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, r: number) => {
    const ab = b.clone().sub(a);
    const tt = clamp(c.clone().sub(a).dot(ab) / Math.max(ab.lengthSq(), 1e-6), 0, 1);
    return a.clone().addScaledVector(ab, tt).distanceTo(c) < r;
  };
  return {
    title: '¡CORTA!',
    hint: `desliza el dedo sobre las fresas para cortar ${need}`,
    keysHint: 'pasa el mouse por encima de las fresas',
    duration: 11,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      c.hero.position.set(c.gs.halfW - 1.2, -c.gs.halfH + 0.3, 0.6);
      c.hero.scale.setScalar(1);
      c.gs.level.add(c.hero);
      c.setStatus(`0/${need}`);
    },
    down(p) {
      last = p.clone();
    },
    move(p) {
      if (!last) {
        last = p.clone();
        return;
      }
      for (let i = fruits.length - 1; i >= 0; i--) {
        const f = fruits[i];
        if (!segHit(last, p, f.obj.position, f.r)) continue;
        fruits.splice(i, 1);
        cut++;
        ctx.setStatus(`${cut}/${need}`);
        ctx.sound.pop();
        ctx.gs.confetti.burst(f.obj.position.clone(), 30, 0.45);
        // dos mitades que salen volando
        for (const side of [-1, 1]) {
          const half = f.obj.clone();
          half.scale.set(0.5, 1, 1);
          half.position.copy(f.obj.position).add(new THREE.Vector3(side * 0.15, 0, 0));
          ctx.gs.level.add(half);
          halves.push({ obj: half, v: new THREE.Vector3(side * 2.5, 2, 0), spin: side * 6 });
        }
        ctx.gs.level.remove(f.obj);
        if (cut % 2 === 0) hop(ctx.hero, 0.35);
      }
      last = p.clone();
    },
    up() {
      last = null;
    },
    update(dt) {
      const { gs } = ctx;
      spawn -= dt;
      if (spawn <= 0) {
        spawn = rand(0.45, 0.8);
        const obj = strawberry();
        obj.position.set(rand(-gs.halfW + 1.2, gs.halfW - 1.8), -gs.halfH - 0.6, 0);
        gs.level.add(obj);
        const v = new THREE.Vector3(rand(-1.2, 1.2), rand(8.5, 10.5), 0);
        fruits.push({ obj, v, r: 0.5 });
      }
      for (let i = fruits.length - 1; i >= 0; i--) {
        const f = fruits[i];
        f.v.y -= 9 * dt;
        f.obj.position.addScaledVector(f.v, dt);
        f.obj.rotation.z += dt * 2;
        if (f.obj.position.y < -gs.halfH - 1.2 && f.v.y < 0) {
          gs.level.remove(f.obj);
          fruits.splice(i, 1);
        }
      }
      for (const h of halves) {
        h.v.y -= 9 * dt;
        h.obj.position.addScaledVector(h.v, dt);
        h.obj.rotation.z += h.spin * dt;
      }
      return cut >= need ? 'win' : null;
    },
  };
}

// ───────────────────────── 17 · ¡ATRAPA LA ESTRELLA! ─────────────────────────

export function chaseStars(): MicroGame {
  let ctx: MicroCtx;
  const need = 5;
  let got = 0;
  let star: THREE.Mesh | null = null;
  let life = 0;
  const target = new THREE.Vector3();
  const place = () => {
    const { gs } = ctx;
    if (star) gs.level.remove(star);
    star = star3D(PALETTE.butter, 0.42);
    star.position.set(rand(-gs.halfW + 1, gs.halfW - 1), rand(-gs.halfH + 1, gs.halfH - 1.4), 0);
    star.scale.setScalar(0.001);
    gs.level.add(star);
    gsap.to(star.scale, { x: 1, y: 1, z: 1, duration: 0.4, ease: 'back.out(2)' });
    life = 2.6;
  };
  return {
    title: '¡ATRAPA LA ESTRELLA!',
    hint: `lleva a tu muñequito hasta ${need} estrellas antes de que desaparezcan`,
    keysHint: 'flechas o el mouse para moverte',
    duration: 13,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      c.hero.position.set(0, -0.5, 0);
      c.hero.scale.setScalar(0.9);
      c.gs.level.add(c.hero);
      target.copy(c.hero.position);
      c.setStatus(`0/${need}`);
      place();
    },
    down: (p) => void target.copy(p).add(new THREE.Vector3(0, -0.45, 0)),
    move: (p) => void target.copy(p).add(new THREE.Vector3(0, -0.45, 0)),
    update(dt, t) {
      const { hero } = ctx;
      const d = target.clone().sub(hero.position);
      hero.position.addScaledVector(d, Math.min(1, dt * 6));
      hero.rotation.z = clamp(-d.x * 0.12, -0.4, 0.4);
      hero.rotation.y = Math.sin(t * 6) * 0.2;
      if (star) {
        star.rotation.y = t * 3;
        life -= dt;
        const center = hero.position.clone().add(new THREE.Vector3(0, 0.45, 0));
        if (star.position.distanceTo(center) < 0.75) {
          got++;
          ctx.setStatus(`${got}/${need}`);
          ctx.sound.chime();
          ctx.gs.confetti.burst(star.position.clone(), 40, 0.5);
          squash(hero);
          if (got < need) place();
          else {
            ctx.gs.level.remove(star);
            star = null;
          }
        } else if (life <= 0) place();
      }
      return got >= need ? 'win' : null;
    },
  };
}

// ───────────────────────── 18 · ¡SOPLA! ─────────────────────────

export function blowCandles(): MicroGame {
  let ctx: MicroCtx;
  const count = 8;
  let holding = false;
  let meter = 0;
  let progress = 0;
  let out = 0;
  const candles: THREE.Group[] = [];
  let fill: THREE.Mesh;
  const ZONE = [0.5, 0.85];
  return {
    title: '¡SOPLA!',
    hint: 'mantén presionado para soplar: mantén la fuerza en la zona verde (si soplas muy fuerte, se prenden otra vez)',
    keysHint: 'mantén espacio (o el clic) para soplar',
    duration: 12,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      const cake = new THREE.Group();
      const sponge = box(PALETTE.sponge, 4.2, 0.9, 1.2, 0.12);
      sponge.position.y = 0.45;
      cake.add(sponge);
      const icing = box(PALETTE.pink, 4.3, 0.18, 1.3, 0.08);
      icing.position.y = 0.95;
      cake.add(icing);
      for (let i = 0; i < count; i++) {
        const k = candle(pick(COLORS), 0.6);
        k.position.set((i - (count - 1) / 2) * 0.48, 1.04, 0);
        cake.add(k);
        candles.push(k);
      }
      cake.position.set(-0.6, -1.4, 0);
      c.gs.level.add(cake);
      // medidor de fuerza
      const frame = box('#ffffff', 0.5, 3.2, 0.3, 0.1);
      frame.position.set(c.gs.halfW - 1, 0, 0);
      c.gs.level.add(frame);
      const zone = new THREE.Mesh(new THREE.BoxGeometry(0.52, 3 * (ZONE[1] - ZONE[0]), 0.32), new THREE.MeshBasicMaterial({ color: PALETTE.mint }));
      zone.position.set(frame.position.x, -1.5 + 3 * ((ZONE[0] + ZONE[1]) / 2), 0.01);
      c.gs.level.add(zone);
      fill = new THREE.Mesh(new THREE.BoxGeometry(0.34, 3, 0.36), toon(PALETTE.sky));
      fill.geometry.translate(0, 1.5, 0);
      fill.position.set(frame.position.x, -1.5, 0.02);
      c.gs.level.add(fill);
      c.hero.position.set(-c.gs.halfW + 1.1, -c.gs.halfH + 0.3, 0.6);
      c.hero.scale.setScalar(1.1);
      c.hero.rotation.y = 0.6;
      c.gs.level.add(c.hero);
      c.setStatus(`0/${count}`);
    },
    down: () => void (holding = true),
    up: () => void (holding = false),
    update(dt, t) {
      meter = clamp(meter + (holding ? 0.75 : -0.9) * dt, 0, 1);
      fill.scale.y = Math.max(0.001, meter);
      const inZone = meter >= ZONE[0] && meter <= ZONE[1];
      const tooMuch = meter > ZONE[1];
      if (inZone) progress += dt;
      if (tooMuch && out > 0 && Math.floor(t * 4) !== Math.floor((t - dt) * 4)) {
        // muy fuerte: ¡se prende una otra vez!
        out--;
        candles[out].userData.flame.visible = true;
        ctx.sound.pop();
        progress = out * 0.3;
      }
      const shouldOut = Math.min(count, Math.floor(progress / 0.3));
      while (out < shouldOut) {
        candles[out].userData.flame.visible = false;
        out++;
        ctx.sound.tick();
      }
      ctx.setStatus(`${out}/${count}`);
      candles.forEach((k, i) => {
        const f = k.userData.flame as THREE.Object3D;
        f.rotation.z = holding ? -0.5 * meter : Math.sin(t * 9 + i) * 0.1;
      });
      if (out >= count) {
        hop(ctx.hero, 0.6);
        ctx.gs.confetti.burst(new THREE.Vector3(-0.6, 0, 0), 120, 0.8);
        return 'win';
      }
      return null;
    },
  };
}

// ───────────────────────── 19 · ¡MEMORIA! ─────────────────────────

export function simon(): MicroGame {
  let ctx: MicroCtx;
  const length = 4;
  const seq = Array.from({ length }, () => Math.floor(Math.random() * 4));
  let input = 0;
  let ready = false;
  let result: Outcome = null;
  const buttons: THREE.Group[] = [];
  const cols = [PALETTE.rose, PALETTE.sky, PALETTE.butter, PALETTE.mint];
  const flash = (i: number) => {
    const b = buttons[i];
    ctx.sound.tone(i);
    gsap.timeline()
      .to(b.scale, { x: 1.35, y: 1.35, z: 1.35, duration: 0.12, ease: 'power2.out' })
      .to(b.scale, { x: 1, y: 1, z: 1, duration: 0.3, ease: 'power2.in' });
    gsap.timeline().to(b.position, { z: 0.8, duration: 0.12 }).to(b.position, { z: 0, duration: 0.3 });
  };
  return {
    title: '¡MEMORIA!',
    hint: 'mira el orden en que se iluminan los globos y repítelo',
    keysHint: 'teclas 1 a 4 (o ← ↓ ↑ →) o clic en los globos',
    duration: 20,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      const gap = Math.min(1.8, c.gs.halfW * 0.45);
      cols.forEach((col, i) => {
        const b = balloon(col);
        b.position.set((i - 1.5) * gap, 0.4, 0);
        c.gs.level.add(b);
        buttons.push(b);
      });
      c.hero.position.set(0, -c.gs.halfH + 0.3, 0.6);
      c.hero.scale.setScalar(1.1);
      c.gs.level.add(c.hero);
      c.setStatus('¡mira!');
      const tl = gsap.timeline({ delay: 0.7 });
      seq.forEach((i) => tl.call(() => flash(i)).to({}, { duration: 0.65 }));
      tl.call(() => {
        ready = true;
        c.setStatus(`¡tu turno! 0/${length}`);
      });
    },
    key(code) {
      const k = choiceKey(code, buttons.length);
      if (k < 0) return false;
      this.down?.(buttons[k].position.clone());
      return true;
    },
    down(p) {
      if (!ready || result) return;
      const i = buttons.findIndex((b) => Math.abs(p.x - b.position.x) < 0.6 && Math.abs(p.y - b.position.y) < 0.75);
      if (i < 0) return;
      flash(i);
      if (i !== seq[input]) {
        ready = false;
        shake(buttons[i]);
        setTimeout(() => (result = 'lose'), 600);
        return;
      }
      input++;
      ctx.setStatus(`¡tu turno! ${input}/${length}`);
      if (input >= length) {
        ready = false;
        hop(ctx.hero, 0.6);
        ctx.gs.confetti.burst(new THREE.Vector3(0, 0.4, 0), 100, 0.7);
        setTimeout(() => (result = 'win'), 700);
      }
    },
    update(_dt, t) {
      buttons.forEach((b, i) => (b.rotation.z = Math.sin(t * 1.5 + i) * 0.08));
      return result;
    },
  };
}

// ───────────────────────── 20 · ¡CARRERA! ─────────────────────────

export function race(): MicroGame {
  let ctx: MicroCtx;
  let x0 = 0;
  let finish = 0;
  let speed = 0;
  let rival: THREE.Group;
  let rivalSpeed = 0;
  let result: Outcome = null;
  return {
    title: '¡CARRERA!',
    hint: 'toca muy rápido para correr y llegar primero a la meta',
    keysHint: 'espacio (o clic) muy rápido',
    duration: 12,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      x0 = -c.gs.halfW + 1;
      finish = c.gs.halfW - 1.2;
      for (const [y, col] of [[-0.4, PALETTE.mint], [-2.2, PALETTE.lilac]] as const) {
        const lane = box(col, c.gs.halfW * 2 + 1, 0.2, 1.2, 0.08);
        lane.position.set(0, y - 0.1, 0);
        c.gs.level.add(lane);
      }
      const flag = box('#ffffff', 0.12, 3.4, 0.12, 0.04);
      flag.position.set(finish + 0.4, -0.6, 0.3);
      c.gs.level.add(flag);
      const banner = box(PALETTE.rose, 0.7, 0.45, 0.06, 0.04);
      banner.position.set(finish + 0.75, 0.9, 0.3);
      c.gs.level.add(banner);
      c.hero.position.set(x0, -0.4, 0);
      c.hero.scale.setScalar(0.95);
      c.hero.rotation.y = 0.8;
      c.gs.level.add(c.hero);
      rival = c.friends[0] ?? gift(PALETTE.sky);
      rival.position.set(x0, -2.2, 0);
      rival.scale.setScalar(0.95);
      rival.rotation.y = 0.8;
      c.gs.level.add(rival);
      rivalSpeed = (finish - x0) / rand(6.5, 7.5);
      c.setStatus('¡toca, toca, toca!');
    },
    down() {
      speed = Math.min(speed + 0.85, 6.5);
      squash(ctx.hero, 0.95);
    },
    update(dt, t) {
      if (result) return result;
      speed *= 1 - 2.2 * dt;
      ctx.hero.position.x += speed * dt;
      rival.position.x += rivalSpeed * dt;
      ctx.hero.position.y = -0.4 + Math.abs(Math.sin(t * 14)) * 0.12 * Math.min(1, speed / 3);
      rival.position.y = -2.2 + Math.abs(Math.sin(t * 11)) * 0.1;
      if (ctx.hero.position.x >= finish) {
        result = 'win';
        ctx.gs.confetti.burst(new THREE.Vector3(finish, 0.5, 0), 120, 0.8);
      } else if (rival.position.x >= finish) result = 'lose';
      return null;
    },
  };
}

// ───────────────────────── 21 · ¡EL GRAN PASTEL! ─────────────────────────

export function grandFinale(): MicroGame {
  let ctx: MicroCtx;
  const total = 21;
  let out = 0;
  let result: Outcome = null;
  const flames: THREE.Object3D[] = [];
  const crew: THREE.Group[] = [];
  return {
    title: '¡EL GRAN PASTEL!',
    hint: 'el último reto: toca las 21 velas para apagarlas, con todos tus amigos',
    keysHint: 'clic en las velas',
    duration: 45,
    onTimeUp: 'lose',
    start(c) {
      ctx = c;
      const cake = new THREE.Group();
      // pastel de 3 pisos visto de frente: 9 + 7 + 5 = 21 velas.
      // Los pisos son cada vez MENOS profundos: así las velas de cada piso quedan en una franja
      // delante del piso de arriba (con la misma profundidad, las de abajo quedaban escondidas).
      const tiers: [number, number, number, string, string, number][] = [
        [4.6, 0.95, 2.1, PALETTE.sponge, PALETTE.pink, 9],
        [3.6, 0.85, 1.45, PALETTE.vanilla, PALETTE.butter, 7],
        [2.6, 0.75, 0.8, PALETTE.sponge, PALETTE.sky, 5],
      ];
      let y = 0;
      for (const [w, h, depth, body, top, n] of tiers) {
        const b = box(body, w, h, depth, 0.12);
        b.position.y = y + h / 2;
        cake.add(b);
        const ic = box(top, w + 0.1, 0.16, depth + 0.1, 0.07);
        ic.position.y = y + h;
        cake.add(ic);
        for (let i = 0; i < n; i++) {
          const k = candle(pick(COLORS), 0.5);
          k.scale.setScalar(0.85);
          k.position.set((i - (n - 1) / 2) * ((w - 0.5) / (n - 1)), y + h + 0.06, depth / 2 - 0.18);
          cake.add(k);
          flames.push(k.userData.flame);
        }
        y += h + 0.16;
      }
      const portrait = c.gs.halfW < c.gs.halfH;
      const scale = Math.min(portrait ? 1.3 : 1, (c.gs.halfW * 2 - 1) / 4.8);
      cake.scale.setScalar(scale);
      // en vertical el pastel va al centro (abajo quedaba chiquito y con velas difíciles de tocar)
      cake.position.set(0, portrait ? -2.2 : -c.gs.halfH + 1.3, -0.4);
      cake.rotation.x = 0.28; // un poquito inclinado: se ven las velas de todos los pisos
      c.gs.level.add(cake);
      // los cuatro muñequitos, juntos en la fiesta
      [c.hero, ...c.friends].forEach((f, i) => {
        f.scale.setScalar(0.8);
        const side = i % 2 ? 1 : -1;
        f.position.set(side * (c.gs.halfW - 1.0 - Math.floor(i / 2) * 1.0), -c.gs.halfH + (portrait ? 1.2 : 0.25), 0.8);
        f.rotation.y = -side * 0.5;
        c.gs.level.add(f);
        crew.push(f);
      });
      c.setStatus(`0/${total}`);
    },
    down(p) {
      if (result) return;
      // la llama más cercana al dedo (comparadas en el mismo plano que el toque)
      let best: THREE.Object3D | null = null;
      let bestD = 0.5;
      for (const f of flames) {
        if (!f.visible) continue;
        const d = ctx.gs.onPlane(f.getWorldPosition(new THREE.Vector3())).distanceTo(p);
        if (d < bestD) {
          bestD = d;
          best = f;
        }
      }
      if (!best) return;
      best.visible = false;
      out++;
      ctx.setStatus(`${out}/${total}`);
      ctx.sound.tone(out);
      const wp = best.getWorldPosition(new THREE.Vector3());
      ctx.gs.confetti.burst(wp, 14, 0.35);
      hop(crew[out % crew.length], 0.4);
      if (out >= total) {
        ctx.sound.playBirthday();
        crew.forEach((f, i) => setTimeout(() => hop(f, 0.9), i * 150));
        for (let k = 0; k < 4; k++) setTimeout(() => ctx.gs.confetti.burst(new THREE.Vector3(rand(-3, 3), 1, 0), 160, 1), k * 350);
        setTimeout(() => (result = 'win'), 2600);
      }
    },
    update(_dt, t) {
      flames.forEach((f, i) => f.visible && (f.scale.y = 1 + Math.sin(t * 12 + i) * 0.12));
      return result;
    },
  };
}
