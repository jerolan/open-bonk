import { Run } from '../../src/sim/run.ts';
import type { CharacterId } from '../../src/sim/types.ts';

export const newRun = (seed = 1, ...characters: CharacterId[]) =>
  new Run({ seed, players: (characters.length ? characters : (['taiga'] as const)).map((character) => ({ character })) });
