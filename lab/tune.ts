import { OFFICIAL } from '../src/sim/balance.ts';
import type { Run } from '../src/sim/run.ts';
import { configure, PARAMETERS, read, type Overrides } from './catalog.ts';
import { check, type Setup } from './setup.ts';

const RESTART = PARAMETERS.filter((p) => p.restart);

/**
 * Gives a Run in progress the wanted overrides, or throws `InvalidSetup` and changes nothing.
 * What is decided when a Run begins stays as it was, and is named in `waiting`; the returned
 * setup holds all of it for the next Run.
 */
export function retune(run: Run, setup: Setup, overrides: Overrides): { setup: Setup; waiting: string[] } {
  const next = { ...setup, overrides };
  const wanted = check(next);
  const now: Record<string, number> = { ...overrides };
  for (const { path } of RESTART) {
    delete now[path];
    const running = read(run.balance, path);
    if (running !== read(OFFICIAL, path)) now[path] = running;
  }
  run.retune(configure(now));
  return { setup: next, waiting: RESTART.filter(({ path }) => read(run.balance, path) !== read(wanted, path)).map((p) => p.name) };
}
