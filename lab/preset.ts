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

/** Rules applied while a Run was being played. */
export interface Change {
  at: number;
  overrides: Overrides;
}

/** What the lab saw when somebody exported. It describes; importing never uses it. */
export function observe(run: Run, startedAt: number, speed: { asked: number; reached?: number }, begunWith: Overrides, changes: readonly Change[]) {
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
    ...(changes.length && { begunWith, changes: changes.map(({ at, overrides }) => ({ at: round(at), overrides })) }),
  };
}

export function toPreset({ character, seed, scenario, overrides }: Setup, build: string, observed?: ReturnType<typeof observe>): string {
  return JSON.stringify(
    { format: FORMAT, version: VERSION, about: ABOUT, build, rules: RULES, scenario: { id: scenario, version: scenarioOf(scenario).version }, character, seed, overrides, ...(observed && { observed }) },
    null,
    1,
  );
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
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
  if (data.version !== VERSION) return refuse(`This preset has version ${JSON.stringify(data.version)}, and this lab reads version ${VERSION}.`);

  const problems = Object.keys(data).filter((key) => !KNOWN.includes(key)).map((key) => `Unknown field "${key}".`);
  const { scenario, character, seed, overrides } = data;
  if (typeof data.build !== 'string' || typeof data.rules !== 'string') problems.push('The preset does not say which build and rules it came from.');
  if (!isRecord(overrides)) problems.push('The parameters must be a list of names and numbers.');
  if (data.observed !== undefined && !isRecord(data.observed)) problems.push('The observations are malformed.');
  if (!isRecord(scenario) || typeof scenario.id !== 'string') problems.push('The scenario is malformed.');
  else if (Object.hasOwn(SCENARIOS, scenario.id)) {
    const { name, version } = scenarioOf(scenario.id as ScenarioId);
    if (scenario.version !== version) problems.push(`This preset needs version ${JSON.stringify(scenario.version)} of the ${name} scenario, and this lab has version ${version}.`);
  }
  if (problems.length) refuse(...problems);

  const setup = { character, seed, scenario: (scenario as { id: string }).id, overrides } as Setup;
  check(setup);
  const notes: string[] = [];
  if (data.rules !== RULES) notes.push('Official numbers have changed since this preset was made, so whatever it does not override may differ.');
  if (data.build !== build) notes.push(`It was made by build ${data.build}, and this is ${build}. The same setup may play differently.`);
  return { setup, notes };
}
