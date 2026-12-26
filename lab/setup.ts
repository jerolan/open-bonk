import type { Balance } from '../src/sim/balance.ts';
import { CHARACTERS } from '../src/sim/content.ts';
import { Run } from '../src/sim/run.ts';
import type { CharacterId } from '../src/sim/types.ts';
import { configure, InvalidSetup, type Overrides } from './catalog.ts';
import { prepare, scenarioOf, SCENARIOS, type ScenarioId } from './scenarios.ts';

/** Everything that decides how an experiment begins. */
export interface Setup {
  character: CharacterId;
  seed: number;
  scenario: ScenarioId;
  /** Only what differs from the official balance. */
  overrides: Overrides;
}

export const CATS = Object.keys(CHARACTERS) as CharacterId[];
export const MAX_SEED = 2 ** 31 - 1;

/** Checks a whole setup before anything starts, and says everything that is wrong at once. */
export function check({ character, seed, scenario, overrides }: Setup): Balance {
  const problems: string[] = [];
  if (!CATS.includes(character)) problems.push(`Unknown Character "${character}".`);
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED) problems.push(`Seed must be a whole number between 0 and ${MAX_SEED}.`);
  if (!Object.hasOwn(SCENARIOS, scenario)) problems.push(`Unknown scenario "${scenario}".`);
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
  const scenario = scenarioOf(setup.scenario);
  const run = new Run({ seed: setup.seed, players: [{ character: setup.character }], balance, startsAt: scenario.clock(balance) });
  prepare(run, scenario);
  return run;
}
