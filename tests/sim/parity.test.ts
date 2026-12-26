import { describe, expect, it } from 'vitest';
import { expected, PARITY_CASES, trace } from './parity.ts';

/** Long Runs, one after the other, on whatever machine runs the checks. */
const PATIENCE = 180_000;

describe('the released rules', () => {
  const golden = expected();

  it('cover every case', () => expect(Object.keys(golden)).toEqual(PARITY_CASES.map((c) => c.name)));

  for (const c of PARITY_CASES) {
    it(`play ${c.name} exactly like the approved baseline`, () => expect(trace(c)).toEqual(golden[c.name]), PATIENCE);
  }
});
