import { describe, expect, it } from 'vitest';
import { PARAMETERS, read } from '../../lab/catalog.ts';
import { report, written } from '../../scripts/balance-report.ts';
import { OFFICIAL } from '../../src/sim/balance.ts';

describe('the balance report', () => {
  it('in the repository matches the game', () => {
    expect(written(), 'run `npm run balance:report`').toBe(report());
  });

  it('shows the official value of every parameter', () => {
    const rows = written().split('\n').filter((line) => line.endsWith('` |'));
    expect(rows).toHaveLength(PARAMETERS.length);
    for (const [i, p] of PARAMETERS.entries()) expect(rows[i].startsWith(`| ${p.name} | ${read(OFFICIAL, p.path)} |`)).toBe(true);
  });
});