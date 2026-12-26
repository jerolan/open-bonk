import { OFFICIAL } from '../src/sim/balance.ts';
import { TIERS } from '../src/sim/loot.ts';
import { read, type Overrides } from './catalog.ts';
import { drive, type Policy } from './pilot.ts';
import { RULES } from './preset.ts';
import { scenarioOf } from './scenarios.ts';
import { createRun, type Setup } from './setup.ts';

export interface Plan {
  /** The candidate. The other side is the same without its overrides. */
  setup: Omit<Setup, 'seed'>;
  seeds: readonly number[];
  policy: Policy;
  /** Longest time played. A cat that nothing can hurt would otherwise never finish. */
  seconds: number;
}

export type Side = 'official' | 'candidate';

/** One Run of the pilot. Times are on the Run clock, except for `survived`. */
export interface Row {
  seed: number;
  outcome: 'victory' | 'defeat' | 'unfinished';
  survived: number;
  bossAt: number | null;
  bossBeatenAfter: number | null;
  level: number;
  defeats: number;
  damageTaken: number;
  awakeMean: number;
  awakePeak: number;
  earned: number;
  spent: number;
  chests: number;
  firstChestAt: number | null;
  loot: Record<(typeof TIERS)[number], number>;
}

/** Plays one side of one pair. */
export function measure({ setup, policy, seconds }: Plan, side: Side, seed: number): Row {
  const run = createRun({ ...setup, seed, overrides: side === 'official' ? {} : setup.overrides });
  const start = { time: run.time, currency: run.currency, bought: run.purchases };
  let bossAt: number | null = null;
  let [samples, awake, awakePeak] = [0, 0, 0];
  const look = () => {
    // A weak boss can arrive and fall within one step.
    if (run.boss || run.waves.bossesBeaten) bossAt ??= run.time;
    const now = run.enemies.filter((e) => !e.asleep).length;
    awakePeak = Math.max(awakePeak, now);
    if (run.time - start.time < samples) return;
    // The mean takes one sample per second of play.
    samples++;
    awake += now;
  };
  const played = drive(run, policy, seconds, look, false);
  look();
  const round = (n: number) => Math.round(n * 10) / 10;
  return {
    seed,
    outcome: run.phase === 'victory' || run.phase === 'defeat' ? run.phase : 'unfinished',
    survived: round(run.time - start.time),
    bossAt: bossAt && round(bossAt),
    bossBeatenAfter: bossAt && run.phase === 'victory' ? round(run.time - bossAt) : null,
    level: run.level,
    defeats: run.kills,
    damageTaken: played.hurt,
    awakeMean: round(awake / samples),
    awakePeak,
    earned: run.currency + played.spend - start.currency,
    spent: played.spend,
    chests: run.purchases - start.bought,
    firstChestAt: played.boughtAt,
    loot: Object.fromEntries(TIERS.map((tier) => [tier, played.rewards.filter((r) => r.tier === tier).length])) as Row['loot'],
  };
}

const METRICS = {
  survived: 'Survived, s',
  bossAt: 'Boss arrives, clock s',
  bossBeatenAfter: 'Boss beaten after, s',
  level: 'Level',
  defeats: 'Enemies defeated',
  damageTaken: 'Damage taken, HP',
  awakeMean: 'Enemies awake, mean',
  awakePeak: 'Enemies awake, peak',
  earned: 'Run Currency earned',
  spent: 'Run Currency spent',
  chests: 'Chests bought',
  firstChestAt: 'First Chest bought, clock s',
} satisfies Partial<Record<keyof Row, string>>;
type Metric = keyof typeof METRICS;

/** Tenth percentile, median and ninetieth, or nothing when there is nothing to sort. */
type Spread = [number, number, number] | null;
function spread(values: number[]): Spread {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const at = (q: number) => {
    const i = q * (sorted.length - 1);
    const low = sorted[Math.floor(i)];
    return Math.round((low + (sorted[Math.ceil(i)] - low) * (i % 1)) * 10) / 10;
  };
  return [at(0.1), at(0.5), at(0.9)];
}

const LIMITS = [
  'The pilot is a script, not a person. It follows a fixed route and a fixed list of favorite Upgrades, sees everything around it, and never gets better or tired.',
  'Winning or surviving here does not show that a rule is fair or fun for people. Use it to see in which direction a change pushes, then play it.',
  'Pairs share a seed, but after the first difference the two Runs drift apart, so a single pair says little.',
  'Times of a boss or a Chest leave out the Runs that never got there. The number of Runs is beside each value.',
];

export interface Comparison {
  format: 'open-bonk-comparison';
  version: 1;
  build: string;
  rules: string;
  scenario: { id: string; version: number };
  character: string;
  overrides: Overrides;
  policy: Policy;
  seconds: number;
  seeds: number[];
  notes: string[];
  limits: string[];
  summary: Record<Side, { outcomes: Record<Row['outcome'], number>; loot: Row['loot'] }>;
  /** `change` is candidate minus official in the pairs where both have a value. */
  metrics: Record<Metric, Record<Side, { runs: number; spread: Spread }> & { change: { pairs: number; spread: Spread; higher: number; equal: number; lower: number } }>;
  runs: Record<Side, Row[]>;
}

export function compare(plan: Plan, runs: Record<Side, Row[]>, build: string, notes: string[]): Comparison {
  const total = (side: Side) => ({
    outcomes: Object.fromEntries((['victory', 'defeat', 'unfinished'] as const).map((o) => [o, runs[side].filter((r) => r.outcome === o).length])) as Record<Row['outcome'], number>,
    loot: Object.fromEntries(TIERS.map((tier) => [tier, runs[side].reduce((sum, r) => sum + r.loot[tier], 0)])) as Row['loot'],
  });
  const metric = (key: Metric) => {
    const of = (side: Side) => {
      const values = runs[side].map((r) => r[key]).filter((v) => v !== null);
      return { runs: values.length, spread: spread(values) };
    };
    const changes = runs.official.flatMap((r, i) => {
      const [a, b] = [r[key], runs.candidate[i][key]];
      return a === null || b === null ? [] : [b - a];
    });
    const count = (test: (n: number) => boolean) => changes.filter(test).length;
    return { official: of('official'), candidate: of('candidate'), change: { pairs: changes.length, spread: spread(changes), higher: count((n) => n > 0), equal: count((n) => n === 0), lower: count((n) => n < 0) } };
  };
  const { scenario, character, overrides } = plan.setup;
  return {
    format: 'open-bonk-comparison', version: 1, build, rules: RULES,
    scenario: { id: scenario, version: scenarioOf(scenario).version }, character, overrides,
    policy: plan.policy, seconds: plan.seconds, seeds: [...plan.seeds], notes, limits: LIMITS,
    summary: { official: total('official'), candidate: total('candidate') },
    metrics: Object.fromEntries((Object.keys(METRICS) as Metric[]).map((key) => [key, metric(key)])) as Comparison['metrics'],
    runs,
  };
}

export function toMarkdown(c: Comparison): string {
  const show = (s: Spread) => (s ? `${s[1]} (${s[0]} to ${s[2]})` : 'none');
  const n = c.seeds.length;
  const sides = ['official', 'candidate'] as const;
  return [
    `# ${scenarioOf(c.scenario.id as Setup['scenario']).name} scenario, ${n} paired ${n === 1 ? 'Run' : 'Runs'}`,
    '',
    `- Build ${c.build}, official rules ${c.rules}, scenario version ${c.scenario.version}`,
    `- Character ${c.character}, \`${c.policy}\` pilot, at most ${c.seconds} s of play`,
    `- Seeds ${c.seeds.join(', ')}`,
    `- Candidate: ${Object.entries(c.overrides).map(([path, value]) => `\`${path}\` = ${value} (official ${read(OFFICIAL, path)})`).join(', ') || 'no change, so both sides must be equal'}`,
    ...c.notes.map((note) => `- Note: ${note}`),
    '',
    '| Result | Official | Candidate |',
    '| --- | ---: | ---: |',
    ...(['victory', 'defeat', 'unfinished'] as const).map((o) => `| Runs: ${o} | ${sides.map((s) => c.summary[s].outcomes[o]).join(' | ')} |`),
    ...TIERS.map((tier) => `| ${tier} loot | ${sides.map((s) => c.summary[s].loot[tier]).join(' | ')} |`),
    '',
    'Median, with the 10th to 90th percentile. Change is candidate minus official within each pair.',
    '',
    '| Metric | Official | Runs | Candidate | Runs | Change | Pairs higher / equal / lower |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    ...(Object.keys(METRICS) as Metric[]).map((key) => {
      const { official, candidate, change } = c.metrics[key];
      return `| ${METRICS[key]} | ${show(official.spread)} | ${official.runs} | ${show(candidate.spread)} | ${candidate.runs} | ${show(change.spread)} | ${change.higher} / ${change.equal} / ${change.lower} |`;
    }),
    '',
    '## What this cannot tell',
    '',
    ...c.limits.map((limit) => `- ${limit}`),
    '',
  ].join('\n');
}
