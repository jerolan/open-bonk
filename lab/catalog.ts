import { freeze, OFFICIAL, type Balance } from '../src/sim/balance.ts';

/** What a person needs to know to change one number of the balance. */
export interface Parameter {
  /** Where it lives in `OFFICIAL`, such as `progression.bossTime`. */
  path: string;
  name: string;
  description: string;
  unit: string;
  min: number;
  max: number;
  integer?: boolean;
}

export const PARAMETERS: readonly Parameter[] = [
  {
    path: 'progression.bossTime',
    name: 'Boss arrival',
    description: 'When the first boss arrives. Waves, enemy strength and prices keep following the Run clock.',
    unit: 's',
    min: 15,
    max: 3600,
  },
];

/** Temporary values by path. */
export type Overrides = Readonly<Record<string, number>>;

/** Says everything that is wrong at once. Nothing was applied. */
export class InvalidSetup extends Error {
  constructor(readonly problems: readonly string[]) {
    super(problems.join('\n'));
  }
}

const BY_PATH = new Map(PARAMETERS.map((p) => [p.path, p]));

export const read = (balance: Balance, path: string): number =>
  path.split('.').reduce<unknown>((at, key) => (at as Record<string, unknown>)[key], balance) as number;

/** The official balance with some numbers replaced. Throws `InvalidSetup` unless every one of them is valid. */
export function configure(overrides: Overrides): Balance {
  const entries = Object.entries(overrides);
  const problems = entries.flatMap(([path, value]) => check(path, value) ?? []);
  if (problems.length) throw new InvalidSetup(problems);
  if (!entries.length) return OFFICIAL;
  const balance = structuredClone(OFFICIAL);
  for (const [path, value] of entries) {
    const keys = path.split('.');
    const last = keys.pop()!;
    const home = keys.reduce<Record<string, unknown>>((at, key) => at[key] as Record<string, unknown>, balance);
    home[last] = value;
  }
  return freeze(balance);
}

function check(path: string, value: unknown): string | undefined {
  const p = BY_PATH.get(path);
  if (!p) return `Unknown parameter "${path}".`;
  if (typeof value !== 'number' || !Number.isFinite(value)) return `${p.name} must be a number.`;
  if (p.integer && !Number.isInteger(value)) return `${p.name} must be a whole number.`;
  if (value < p.min || value > p.max) return `${p.name} must be between ${p.min} and ${p.max} ${p.unit}`.trimEnd() + '.';
  return undefined;
}
