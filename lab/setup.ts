import type { Balance } from '../src/sim/balance.ts';
import { CHARACTERS } from '../src/sim/content.ts';
import { Run } from '../src/sim/run.ts';
import type { CharacterId } from '../src/sim/types.ts';
import { configure, InvalidSetup, type Overrides } from './catalog.ts';

/** Everything that decides how an experiment begins. */
export interface Setup {
  character: CharacterId;
  seed: number;
  /** Only what differs from the official balance. */
  overrides: Overrides;
}

export const CATS = Object.keys(CHARACTERS) as CharacterId[];
export const MAX_SEED = 2 ** 31 - 1;

/** Checks a whole setup before anything starts, and says everything that is wrong at once. */
export function check({ character, seed, overrides }: Setup): Balance {
  const problems: string[] = [];
  if (!CATS.includes(character)) problems.push(`Unknown Character "${character}".`);
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) problems.push(`Seed must be a whole number between 0 and ${MAX_SEED}.`);
  try {
    const balance = configure(overrides);
    if (!problems.length) return balance;
  } catch (e) {
    if (!(e instanceof InvalidSetup)) throw e;
    problems.push(...e.problems);
  }
  throw new InvalidSetup(problems);
}

/** The one way to begin an experiment, for the lab, the tests and the command line. */
export function createRun(setup: Setup): Run {
  const balance = check(setup);
  return new Run({ seed: setup.seed, players: [{ character: setup.character }], balance });
}
