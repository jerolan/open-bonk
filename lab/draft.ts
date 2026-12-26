import type { CharacterId } from '../src/sim/types.ts';
import { OFFICIAL } from '../src/sim/balance.ts';
import { read, type Overrides } from './catalog.ts';
import type { ScenarioId } from './scenarios.ts';
import type { Setup } from './setup.ts';

/** What has been typed so far. It means nothing until all of it is checked. */
export interface Draft {
  character: CharacterId;
  seed: string;
  scenario: ScenarioId;
  /** Text by parameter path. Untouched parameters stay out. */
  values: Record<string, string>;
}

/** All digits, since typed exponents are refused. In the ranges of the catalog only tiny numbers have one. */
function plain(value: number): string {
  const [digits, exponent] = String(value).split('e-');
  return exponent ? `0.${'0'.repeat(Number(exponent) - 1)}${digits.replace('.', '')}` : digits;
}

/** Overrides as somebody would have typed them. */
export const valuesOf = (overrides: Overrides): Draft['values'] => Object.fromEntries(Object.entries(overrides).map(([path, value]) => [path, plain(value)]));

/** Text that is not a plain decimal number becomes NaN, so checking can refuse it by name. */
const number = (typed: string) => (/^\s*[+-]?(\d+\.?\d*|\.\d+)\s*$/.test(typed) ? Number(typed) : NaN);

export function toSetup({ character, seed, scenario, values }: Draft): Setup {
  const overrides: Record<string, number> = {};
  for (const [path, typed] of Object.entries(values)) {
    const value = number(typed);
    // Typing the official number again is not a change.
    if (value !== read(OFFICIAL, path)) overrides[path] = value;
  }
  return { character, seed: number(seed), scenario, overrides: overrides satisfies Overrides };
}
