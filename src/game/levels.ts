import type { LevelDef } from './microgames';
import { catchCake, popBalloons, stackCake } from './microgames';
import { dodge, shellGame, runner, pinata, rhythm, claw, countCandles, pairs, balance } from './games2';
import { slingshot, maze, inflate, slice, chaseStars, blowCandles, simon, race, grandFinale } from './games3';

/**
 * 21 retos para 21 años. El orden alterna gestos (arrastrar, tocar, mantener, deslizar)
 * y sube la dificultad poco a poco. El 21 es la fiesta final con todos los muñequitos.
 */
export const LEVELS: LevelDef[] = [
  { name: 'Atrapa el pastel', make: catchCake },
  { name: 'Revienta globos', make: popBalloons },
  { name: 'Apila el pastel', make: stackCake },
  { name: 'Esquiva', make: dodge },
  { name: '¿Dónde quedó?', make: shellGame },
  { name: 'Salta', make: runner },
  { name: 'La piñata', make: pinata },
  { name: 'Al ritmo', make: rhythm },
  { name: 'La garra', make: claw },
  { name: 'Cuenta velas', make: countCandles },
  { name: 'Parejas', make: pairs },
  { name: 'Equilibra', make: balance },
  { name: 'Lanza', make: slingshot },
  { name: 'Laberinto', make: maze },
  { name: 'Infla', make: inflate },
  { name: 'Corta fresas', make: slice },
  { name: 'Estrellas', make: chaseStars },
  { name: 'Sopla', make: blowCandles },
  { name: 'Memoria', make: simon },
  { name: 'Carrera', make: race },
  { name: '¡El gran pastel!', make: grandFinale },
];
