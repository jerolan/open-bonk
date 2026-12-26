import { OFFICIAL } from '../src/sim/balance.ts';
import type { Run } from '../src/sim/run.ts';
import { InvalidSetup, PARAMETERS, read, type Overrides } from './catalog.ts';
import { scenarioOf, SCENARIOS, type ScenarioId } from './scenarios.ts';
import { check, type Setup } from './setup.ts';

const FORMAT = 'open-bonk-lab';
/** Raise it when an older lab could not read what a newer one writes, or would misread it. */
const VERSION = 1;
const MAX_LENGTH = 50_000;
const ABOUT = 'Reproduces how the Run begins: rules, seed, Character and scenario. It is not a replay, because it does not hold what the player did.';

/** Changes when any official number does, so an old preset can say that the rules moved. */
export const RULES = (() => {
  let h = 2166136261;
  for (const c of PARAMETERS.map((p) => `${p.path}=${read(OFFICIAL, p.path)}`).join()) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0).toString(16).padStart(8, '0');
})();

/** What was applied while a Run was being played. */
export interface Change {
  at: number;
  /** Only the parameters that became another number. One that was reset has its official number. */
  values: Overrides;
}

export function change(at: number, from: Overrides, to: Overrides): Change {
  const wanted = (overrides: Overrides, path: string) => overrides[path] ?? read(OFFICIAL, path);
  const paths = Object.keys({ ...from, ...to }).filter((path) => wanted(from, path) !== wanted(to, path));
  return { at, values: Object.fromEntries(paths.map((path) => [path, wanted(to, path)])) };
}

/** What the lab saw when somebody exported. It describes; importing never uses it. */
export function observe(run: Run, startedAt: number, speed: { asked: number; reached?: number }, changes: readonly Change[], waiting: readonly string[]) {
  const [p] = run.players;
  const round = (n: number) => Math.round(n * 100) / 100;
  return {
    clock: round(run.time),
    played: round(run.time - startedAt),
    phase: run.phase,
    level: run.level,
    kills: run.kills,
    damage: Math.round(p.damageDealt),
    health: [round(p.hp), round(p.stats.maxHp)],
    currency: run.currency,
    chestsBought: run.purchases,
    enemies: run.enemies.length,
    ...(run.boss && { boss: [Math.round(run.boss.hp), Math.round(run.boss.maxHp)] }),
    bossesBeaten: run.waves.bossesBeaten,
    weapons: Object.fromEntries(p.weapons.map((w) => [w.evolution ?? w.id, w.level])),
    passives: { ...p.passives },
    loot: { ...p.loot },
    speed: { asked: speed.asked, ...(speed.reached !== undefined && { reached: round(speed.reached) }) },
    // Without this, a Run that was tuned halfway would look as if it had begun that way.
    ...(changes.length && { changes: changes.map(({ at, values }) => ({ at: round(at), values })) }),
    ...(waiting.length && { waitingForRestart: [...waiting] }),
  };
}

/** `setup` is how the Run began. What was changed since belongs to the observations. */
export function toPreset(setup: Setup, build: string, observed?: Observed): string {
  const changes = observed?.changes ?? [];
  const keeping = (n: number) => write(setup, build, n === changes.length ? observed : { ...observed!, changes: changes.slice(changes.length - n), earlierChangesLeftOut: changes.length - n });
  const all = keeping(changes.length);
  if (all.length <= MAX_LENGTH) return all;
  // As many of the latest changes as fit, since those explain the most.
  let [fits, tooMany] = [0, changes.length];
  while (tooMany - fits > 1) {
    const n = Math.floor((fits + tooMany) / 2);
    if (keeping(n).length <= MAX_LENGTH) fits = n;
    else tooMany = n;
  }
  return keeping(fits);
}

function write({ character, seed, scenario, overrides }: Setup, build: string, observed?: Observed): string {
  return JSON.stringify(
    { format: FORMAT, version: VERSION, about: ABOUT, build, rules: RULES, scenario: { id: scenario, version: scenarioOf(scenario).version }, character, seed, overrides, ...(observed && { observed }) },
    null,
    1,
  );
}

type Observed = ReturnType<typeof observe> & { changes?: Change[]; earlierChangesLeftOut?: number };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Names a refused version without repeating a whole structure. */
const shown = (version: unknown) => (typeof version === 'number' || typeof version === 'string' ? `version ${JSON.stringify(version)}` : 'a malformed version');
/** They end up in reports, so nothing else may hide in them. */
const isName = (value: unknown) => typeof value === 'string' && /^[\w.+-]{1,80}$/.test(value);
const KNOWN = ['format', 'version', 'about', 'build', 'rules', 'scenario', 'character', 'seed', 'overrides', 'observed'];

/**
 * Reads untrusted text. Returns a setup that is ready to start, with what may differ from the
 * original in `notes`, or throws `InvalidSetup`.
 */
export function fromPreset(text: string, build: string): { setup: Setup; notes: string[] } {
  const refuse = (...problems: string[]): never => {
    throw new InvalidSetup(problems);
  };
  if (text.length > MAX_LENGTH) refuse('This is too long to be a preset.');
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    refuse('This is not a complete preset. Copy all of it, from { to }.');
  }
  if (!isRecord(data) || data.format !== FORMAT) return refuse('This is not a preset of the Debug Lab.');
  if (data.version !== VERSION) return refuse(`This preset has ${shown(data.version)}, and this lab reads version ${VERSION}.`);

  const problems = Object.keys(data).filter((key) => !KNOWN.includes(key)).map((key) => `Unknown field "${key}".`);
  const { scenario, character, seed, overrides } = data;
  if (!isName(data.build) || !isName(data.rules)) problems.push('The preset does not say which build and rules it came from.');
  if (typeof character !== 'string') problems.push('The Character is malformed.');
  if (!isRecord(overrides)) problems.push('The parameters must be a list of names and numbers.');
  if (data.observed !== undefined && !isRecord(data.observed)) problems.push('The observations are malformed.');
  if (!isRecord(scenario) || typeof scenario.id !== 'string') problems.push('The scenario is malformed.');
  else if (Object.hasOwn(SCENARIOS, scenario.id)) {
    const { name, version } = scenarioOf(scenario.id as ScenarioId);
    if (scenario.version !== version) problems.push(`This preset needs ${shown(scenario.version)} of the ${name} scenario, and this lab has version ${version}.`);
  }
  if (problems.length) refuse(...problems);

  const setup = { character, seed, scenario: (scenario as { id: string }).id, overrides } as Setup;
  check(setup);
  const notes: string[] = [];
  if (data.rules !== RULES) notes.push('Official numbers have changed since this preset was made, so whatever it does not override may differ.');
  if (data.build !== build) notes.push(`It was made by build ${data.build}, and this is ${build}. The same setup may play differently.`);
  if (isRecord(data.observed) && Array.isArray(data.observed.changes)) notes.push('Parameters were changed while that Run was played. This begins as it began, without those changes.');
  return { setup, notes };
}
