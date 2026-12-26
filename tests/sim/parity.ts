import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { Run } from '../../src/sim/run.ts';
import type { CharacterId, ModifierId, WeaponId } from '../../src/sim/types.ts';
import { drive, type Policy } from '../../lab/pilot.ts';

/**
 * Seeded Runs whose every observable detail is pinned in `parity.json`. The file was first
 * written by build 87ccf57, before balance became configurable. Only a deliberate, reviewed
 * change of the official rules may rewrite it: `npm run parity:write`.
 */
export interface ParityCase {
  name: string;
  seed: number;
  players: { character: CharacterId; item?: WeaponId }[];
  policy: Policy;
  seconds: number;
  modifiers?: ModifierId[];
}

export const PARITY_CASES: ParityCase[] = [
  { name: 'solo Taiga', seed: 1, players: [{ character: 'taiga' }], policy: 'strategic', seconds: 1500 },
  { name: 'solo Cabesita', seed: 2, players: [{ character: 'cabesita' }], policy: 'greedy', seconds: 1500 },
  { name: 'solo Kobe', seed: 3, players: [{ character: 'kobe' }], policy: 'strategic', seconds: 1500 },
  { name: 'solo Wallenna', seed: 4, players: [{ character: 'wallenna' }], policy: 'greedy', seconds: 1500 },
  { name: 'solo with other Weapons and Challenges', seed: 5, players: [{ character: 'taiga', item: 'yarn' }], policy: 'strategic', seconds: 600, modifiers: ['crowded', 'espresso', 'legday'] },
  { name: 'co-op Cabesita and Kobe', seed: 6, players: [{ character: 'cabesita' }, { character: 'kobe' }], policy: 'greedy', seconds: 1500 },
  { name: 'co-op Taiga and Wallenna with Challenges', seed: 7, players: [{ character: 'taiga', item: 'hairball' }, { character: 'wallenna' }], policy: 'strategic', seconds: 900, modifiers: ['crowded', 'legday'] },
];

export const PARITY_FILE = new URL('./parity.json', import.meta.url);

/** A readable summary, so a mismatch says something, and a digest of the whole trajectory. */
export function trace({ seed, players, policy, seconds, modifiers }: ParityCase) {
  const run = new Run({ seed, players, modifiers });
  const digest = createHash('sha256');
  const record = () =>
    digest.update(JSON.stringify([
      run.phase, run.time, run.xp, run.progress, run.level, run.kills, run.currency, run.purchases, run.experienceNeeded,
      run.players.map((p) => [p.x, p.y, p.z, p.hp, p.downed, p.stats, p.weapons, p.passives, p.loot, p.damageDealt]),
      run.enemies.map((e) => [e.id, e.type, e.x, e.z, e.hp, e.maxHp, e.radius, e.act]),
      run.shots.map((s) => [s.look, s.x, s.z, s.damage, s.radius, s.life]),
      run.hazards.map((h) => [h.kind, h.x, h.z, h.damage]),
      run.gems.map((g) => [g.x, g.z, g.value]),
      run.discoveries.list.map((d) => [d.id, d.kind, d.x, d.z, d.chest, d.pack, d.done]),
    ]));
  let actions = 0;
  const result = drive(run, policy, seconds, () => { if (actions++ % 120 === 0) record(); });
  record();
  return {
    phase: result.phase, time: run.time, level: run.level, xp: run.xp, kills: run.kills, currency: run.currency, purchases: run.purchases, bossesBeaten: run.waves.bossesBeaten,
    evolutions: result.evolutions, rewards: result.rewards.length, damage: result.damage, hurt: result.hurt, digest: digest.digest('hex'),
  };
}

export const expected = (): Record<string, ReturnType<typeof trace>> => JSON.parse(readFileSync(PARITY_FILE, 'utf8'));

if (process.argv.includes('--write')) {
  const all = Object.fromEntries(PARITY_CASES.map((c) => [c.name, trace(c)]));
  writeFileSync(PARITY_FILE, JSON.stringify(all, null, 2) + '\n');
}
