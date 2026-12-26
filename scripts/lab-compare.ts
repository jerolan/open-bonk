import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { parseArgs } from 'node:util';
import { isMainThread, parentPort, Worker, workerData } from 'node:worker_threads';
import { buildName } from '../lab/build-name.ts';
import { InvalidSetup } from '../lab/catalog.ts';
import { compare, measure, toMarkdown, type Plan, type Row, type Side } from '../lab/compare.ts';
import type { Policy } from '../lab/pilot.ts';
import { fromPreset } from '../lab/preset.ts';
import { MAX_SEED } from '../lab/setup.ts';

const USAGE = `Plays the same seeds with the official rules and with those of a preset, and compares them.

npm run lab:compare -- --preset FILE [options]

  --preset FILE    Exported by the Debug Lab with "Share preset"
  --seeds LIST     Such as 1-20 or 3,7,11. Without it, seeds count up from the one in the preset
  --sample N       How many of those seeds to play (all of them, or 10 without --seeds)
  --policy NAME    strategic (default), greedy, none or idle
  --seconds N      Longest time played per Run (default 1800)
  --json FILE      Also write every number to this file
`;
const POLICIES: readonly string[] = ['strategic', 'greedy', 'none', 'idle'] satisfies Policy[];
const MOST = 1000;

type Job = { side: Side; seed: number };

/** Everything is checked before the first Run, so a mistake costs nothing. */
function read(): { plan: Plan; notes: string[]; json?: string } | undefined {
  const { values } = parseArgs({
    options: { preset: { type: 'string' }, seeds: { type: 'string' }, sample: { type: 'string' }, policy: { type: 'string', default: 'strategic' }, seconds: { type: 'string', default: '1800' }, json: { type: 'string' }, help: { type: 'boolean' } },
  });
  if (values.help) return undefined;
  const whole = (text: string, name: string, min: number, max: number) => {
    if (!/^\d+$/.test(text) || Number(text) < min || Number(text) > max) throw new InvalidSetup([`${name} must be a whole number between ${min} and ${max}.`]);
    return Number(text);
  };
  if (!values.preset) throw new InvalidSetup(['--preset is missing. See --help.']);
  if (!POLICIES.includes(values.policy)) throw new InvalidSetup([`--policy must be one of ${POLICIES.join(', ')}.`]);
  const seconds = whole(values.seconds, '--seconds', 1, 7200);
  const { setup: { seed, ...setup }, notes } = fromPreset(readFileSync(values.preset, 'utf8'), buildName());

  // Links are the same file under another name.
  const file = (path: string) => { const { dev, ino } = statSync(path, { bigint: true }); return `${dev}:${ino}`; };
  if (values.json && existsSync(values.json) && file(values.json) === file(values.preset)) throw new InvalidSetup(['--json would replace the preset. Choose another file.']);

  const sample = values.sample === undefined ? undefined : whole(values.sample, '--sample', 1, MOST);
  let seeds = Array.from({ length: sample ?? 10 }, (_, i) => seed + i);
  if (values.seeds !== undefined) {
    const listed = values.seeds.split(',').flatMap((part) => {
      const [from, to = from, ...rest] = part.split('-').map((end) => whole(end.trim(), 'Every seed', 0, MAX_SEED));
      if (rest.length || to < from || to - from >= MOST) throw new InvalidSetup([`"${part}" is not a range of at most ${MOST} seeds.`]);
      return Array.from({ length: to - from + 1 }, (_, i) => from + i);
    });
    seeds = listed.slice(0, sample);
    if (sample && listed.length < sample) throw new InvalidSetup([`--sample asks for ${sample} seeds, and --seeds has ${listed.length}.`]);
  }
  if (new Set(seeds).size < seeds.length) throw new InvalidSetup(['A seed is listed twice.']);
  if (seeds.length > MOST || seeds.at(-1)! > MAX_SEED) throw new InvalidSetup([`Use at most ${MOST} seeds, none above ${MAX_SEED}.`]);
  return { plan: { setup, seeds, policy: values.policy as Policy, seconds }, notes, json: values.json };
}

/** Every Run is independent, so the order in which they finish does not matter. */
async function playAll(plan: Plan): Promise<Record<Side, Row[]>> {
  const jobs: Job[] = plan.seeds.flatMap((seed) => [{ side: 'official', seed }, { side: 'candidate', seed }] satisfies Job[]);
  const done = new Map<string, Row>();
  const size = Math.min(jobs.length, Math.max(1, availableParallelism()));
  await Promise.all(
    Array.from({ length: size }, () => new Promise<void>((resolve, reject) => {
      const worker = new Worker(new URL(import.meta.url), { workerData: plan });
      let job = jobs.shift();
      const next = () => (job ? worker.postMessage(job) : void worker.terminate().then(() => resolve()));
      worker.on('error', reject);
      worker.on('message', (row: Row) => {
        done.set(`${job!.side} ${job!.seed}`, row);
        job = jobs.shift();
        next();
      });
      next();
    })),
  );
  const side = (name: Side) => plan.seeds.map((seed) => done.get(`${name} ${seed}`)!);
  return { official: side('official'), candidate: side('candidate') };
}

if (!isMainThread) {
  parentPort!.on('message', ({ side, seed }: Job) => parentPort!.postMessage(measure(workerData as Plan, side, seed)));
} else {
  try {
    const asked = read();
    if (!asked) console.log(USAGE);
    else {
      const started = performance.now();
      const result = compare(asked.plan, await playAll(asked.plan), buildName(), asked.notes);
      console.log(toMarkdown(result));
      if (asked.json) writeFileSync(asked.json, JSON.stringify(result, null, 1) + '\n');
      // Apart from the report, which is the same every time.
      console.error(`${asked.plan.seeds.length * 2} Runs in ${((performance.now() - started) / 1000).toFixed(1)} s`);
    }
  } catch (e) {
    console.error(e instanceof InvalidSetup ? e.message : e instanceof Error ? `${e.name}: ${e.message}` : e);
    // Also stops the Runs that other workers are still playing.
    process.exit(1);
  }
}
