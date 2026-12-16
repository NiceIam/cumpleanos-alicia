/**
 * TODO lo personalizable del regalo vive aquí.
 * Cambia textos y números sin tocar el resto del código.
 */
import type { ThemeName } from './ascii/themes';

export const config = {
  name: 'Alicia',
  /**
   * Estilo del ASCII:
   *  'paper' → fondo crema y trazo café, fiel a la ilustración
   *  'night' → fondo oscuro y trazo claro, estilo terminal
   */
  asciiTheme: 'paper' as ThemeName,
  /** Edad que cumple (las velas con forma de número la usan). */
  age: 21,
  /**
   * Velas del pastel:
   *  'numeros'  → velas con forma de los dígitos de `age` (2 y 1)
   *  'clasicas' → `candles` velitas rayadas
   */
  candleStyle: 'clasicas' as 'numeros' | 'clasicas',
  /** Número de velas clásicas (1–12 se ve bien). */
  candles: 7,
  /** Firma de la carta. */
  from: 'Steven',
  letterTitle: '¡Feliz cumpleaños, Alicia!',
  /** Cada string es un párrafo. Se escriben con efecto máquina de escribir (tocar la carta lo completa). */
  letter: [
    'Hoy quiero desearte un cumpleaños muy feliz. Que Dios te bendiga siempre, te cuide, te guíe en cada paso que des y te permita cumplir cada uno de los sueños y metas que tienes. Espero que esta nueva vuelta al sol esté llena de momentos bonitos, alegrías y muchas razones para sonreír.',
    'Quiero aprovechar este día para decirte que eres una mujer increíble, una gran amiga, una gran hija y, sobre todo, una persona con un corazón muy bonito. Admiro mucho esa forma que tienes de ser, siempre dispuesta a ayudar, a brindar una mano cuando alguien lo necesita. Nunca pierdas esas cualidades tan bonitas que te hacen ser quien eres.',
    'Aunque no llevamos tantísimo tiempo de conocernos, siento que hemos compartido muchos momentos especiales y, sinceramente, me siento muy agradecido con la vida y con Dios por haber puesto en mi camino una amiga como tú. Gracias por tu amistad, por tu buena energía y por haber estado ahí para apoyarme cuando lo he necesitado. Son esos pequeños detalles los que hacen que uno valore de verdad a las personas.',
    'De corazón, espero que la vida te devuelva multiplicado todo lo bonito que das a los demás. Nunca dejes de ser esa mujer tan bacana, alegre, noble y especial. Te mereces cosas maravillosas y espero que estos 21 años sean el comienzo de una etapa llena de éxitos, aprendizajes y muchísima felicidad.',
    '¡Feliz cumpleaños, Alicia! Que Dios te bendiga hoy, mañana y siempre. Un abrazo enorme.',
  ],
  /**
   * Terminal inicial.
   *  '$ …'          → comando: se escribe letra por letra
   *  '[ OK ] …'     → tarea del sistema: gira un spinner y luego marca OK
   *  '{login}'      → "último acceso" con la fecha y hora reales
   *  '{progreso} X' → barra de descarga animada del archivo X
   *  '{dibujo}'     → imprime el dibujo de src/assets/dibujo.txt
   *  cualquier otra → salida del sistema, aparece de golpe
   */
  bootLines: [
    '{login}',
    '$ ssh alicia@cumple.local',
    'conectado a cumple.local (21.0.0.1)',
    '$ sudo ./regalo --para=alicia',
    '[ OK ] verificando destinataria',
    '[ OK ] edad detectada: 21',
    '{progreso} regalo.tar.gz',
    '[ OK ] descifrando mensaje (AES-256)',
    '[ OK ] montando /home/alicia/regalo',
    '$ cat dibujo.txt',
    '{dibujo}',
  ],
  /** Comando que queda escrito esperando el toque para abrir el regalo. */
  bootCommand: './abrir_regalo',

  /**
   * Mensaje al superar el reto 21 (el final del juego).
   * ✏️  Texto de ejemplo: cámbialo por tus palabras, Steven.
   */
  gameFinal: {
    title: '¡21 de 21!',
    message:
      'Superaste los 21 retos, uno por cada año. Así como pasaste cada nivel, sé que vas a lograr todo lo que te propongas en esta nueva etapa. ¡Feliz cumpleaños, Alicia!',
  },

  /** Notitas que salen al reventar cada globo (se reparten en orden y vuelven a empezar). */
  balloonNotes: [
    '¡Pop! Este globo guardaba un abrazo enorme para ti.',
    'Dato curioso: hoy eres oficialmente un año más genial.',
    'Este globo dice que tu risa es contagiosa. Y tiene razón.',
    'Pide otro deseo. Este globo cuenta como vela extra.',
    'Ok, ya rompiste un globo. Ahora ya no hay vuelta atrás: te toca ser feliz.',
  ],
};
