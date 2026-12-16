import gsap from 'gsap';

export const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;
export const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Computador con mouse (no táctil): ahí se muestran las pistas de teclado y mouse. */
export const IS_PC = matchMedia('(hover: hover) and (pointer: fine)').matches;
/** Teclas que equivalen a "tocar": espacio y enter. */
export const isAct = (code: string) => code === 'Space' || code === 'Enter' || code === 'NumpadEnter';

const LETTER_COLORS = ['#f7b5c6', '#ffe08a', '#a9cdee', '#bfe8cf', '#d6c4f2', '#ef8fa8'];

/**
 * Arma un título letra por letra. Cada letra es un <span> con su propio color
 * y un "bamboleo" CSS desfasado, así el texto se siente vivo.
 */
export function buildTitle(el: HTMLElement, lines: string[]) {
  el.innerHTML = '';
  let n = 0;
  for (const [li, line] of lines.entries()) {
    const row = document.createElement('span');
    row.className = `title-line l${li}`;
    for (const ch of line) {
      const s = document.createElement('span');
      s.className = 'ch';
      s.textContent = ch === ' ' ? ' ' : ch;
      s.style.setProperty('--c', LETTER_COLORS[n % LETTER_COLORS.length]);
      s.style.setProperty('--d', `${(n * 0.09) % 1.6}s`);
      row.appendChild(s);
      n++;
    }
    el.appendChild(row);
  }
  return Array.from(el.querySelectorAll<HTMLElement>('.ch'));
}

export function popTitle(chars: HTMLElement[]) {
  return gsap.fromTo(
    chars,
    { y: 90, scale: 0, rotate: () => gsap.utils.random(-40, 40), opacity: 0 },
    { y: 0, scale: 1, rotate: 0, opacity: 1, duration: 0.9, ease: 'back.out(2.2)', stagger: 0.045 },
  );
}

/** Escribe texto carácter por carácter, con un callback por tecla (para el sonido). */
export async function typeInto(el: HTMLElement, text: string, speed = 32, onKey?: () => void, skip?: () => boolean) {
  const cursor = document.createElement('span');
  cursor.className = 'caret';
  el.appendChild(cursor);
  const chars = [...text];
  for (let i = 0; i < chars.length; i++) {
    // si piden saltar, el resto del texto aparece de una vez
    if (skip?.()) {
      cursor.before(chars.slice(i).join(''));
      break;
    }
    const ch = chars[i];
    cursor.before(ch);
    if (ch !== ' ' && onKey) onKey();
    const pause = ch === '.' || ch === ',' || ch === '!' || ch === '¡' ? speed * 6 : speed;
    await wait(pause * (0.6 + Math.random() * 0.8));
  }
  cursor.remove();
}

export function show(el: HTMLElement) {
  el.classList.remove('hidden');
  return gsap.fromTo(el, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.6, ease: 'power2.out' });
}

export function hide(el: HTMLElement, duration = 0.5) {
  return gsap.to(el, {
    autoAlpha: 0,
    duration,
    ease: 'power2.in',
    onComplete: () => el.classList.add('hidden'),
  });
}

/**
 * Pone muñequitos bailando desde los bordes inferiores.
 * Cada uno entra con un salto y luego se mece con una animación CSS.
 */
export function spawnDancers(container: HTMLElement, srcs: string[], count = 4) {
  container.innerHTML = '';
  const narrow = window.innerWidth < 700;
  const total = narrow ? Math.min(count, 2) : count;
  for (let i = 0; i < total; i++) {
    // dos capas: GSAP mueve el "slot" (entrada), CSS balancea la tarjeta (baile).
    // Si ambos animaran el mismo elemento, GSAP congelaría la rotación CSS en su transform.
    const slotEl = document.createElement('div');
    slotEl.className = 'dancer-slot';
    const card = document.createElement('div');
    card.className = 'dancer';
    const img = document.createElement('img');
    img.src = srcs[i % srcs.length]; // alterna GIFs para que los lados no se repitan
    img.alt = '';
    card.appendChild(img);
    slotEl.appendChild(card);
    const leftSide = i % 2 === 0;
    const slot = Math.floor(i / 2);
    slotEl.style[leftSide ? 'left' : 'right'] = `${3 + slot * 15}vw`;
    img.style.setProperty('--flip', leftSide ? '1' : '-1');
    card.style.setProperty('--d', `${i * 0.18}s`);
    container.appendChild(slotEl);
    gsap.fromTo(slotEl, { yPercent: 160 }, { yPercent: 0, duration: 1, ease: 'back.out(1.8)', delay: 0.2 + i * 0.15 });
  }
}
