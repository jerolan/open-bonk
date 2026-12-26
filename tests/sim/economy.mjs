import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { chestPrice, TIERS } from '../../src/sim/loot.ts';
import { play } from '../../lab/pilot.ts';

const parties = ['taiga', 'cabesita', 'kobe', 'wallenna', 'cabesita+kobe', 'taiga+wallenna'];
const policies = ['none', 'idle', 'greedy', 'strategic', 'legacy', 'endless'];

// The original game opened Chests automatically. Drive it with the meadow route.
function exportLegacy(dir) {
  const archive = execFileSync('git', ['archive', 'a74e557', 'src/sim']);
  execFileSync('tar', ['-xf', '-', '-C', dir], { input: archive });
  mkdirSync(join(dir, 'lab'), { recursive: true });
  // Only the pilot imports the price table in this tree. It never presses Buy.
  mkdirSync(join(dir, 'tests/sim'), { recursive: true });
  for (const file of ['lab/pilot.ts', 'tests/sim/new-run.ts', 'src/sim/loot.ts', 'src/sim/balance.ts']) copyFileSync(file, join(dir, file));
  return pathToFileURL(join(dir, 'lab/pilot.ts')).href;
}

async function measure() {
  const dir = mkdtempSync(join(tmpdir(), 'bonk-'));
  try {
    const legacy = exportLegacy(dir);
    const jobs = parties.flatMap(cats => policies.map(policy => ({ cats, policy, legacy })));
    const rows = [];
    async function next() {
      while (jobs.length) {
        const worker = new Worker(new URL(import.meta.url), { workerData: jobs.shift() });
        await new Promise((resolve, reject) => {
          worker.on('message', r => rows.push(r));
          worker.on('error', reject);
          worker.on('exit', code => code ? reject(new Error(`Worker exited ${code}`)) : resolve());
        });
      }
    }
    await Promise.all(Array.from({ length: 4 }, next));
    return rows;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function spread(xs) {
  if (!xs.length) return '-';
  xs.sort((a, b) => a - b);
  return [0.1, 0.5, 0.9].map(q => xs[Math.floor(q * (xs.length - 1))]).join('/');
}
const total = xs => xs.reduce((a, b) => a + b, 0);
const times = xs => `${spread(xs.filter(x => x !== null))} (miss ${xs.filter(x => x === null).length})`;

function summary(rs) {
  const count = test => rs.filter(test).length;
  const sum = key => total(rs.map(r => r[key]));
  const range = key => spread(rs.map(r => r[key]));
  const economy = rs[0].policy === 'legacy' ? {} : {
    affordable: times(rs.map(r => r.first)), firstBuy: times(rs.map(r => r.boughtAt)), spend: range('spend'),
    buys: range('bought'), boughtSeen: `${sum('bought')}/${sum('seenChests')}`, boughtInRange: `${sum('bought')}/${sum('inRange')}`,
    cleared: count(r => r.seenChests && r.bought === r.seenChests), crowns: `${sum('legendary')}/${sum('seenLegendary')}`,
    packs: `${sum('packs')}/${sum('gongs')}`,
  };
  return { n: rs.length, ...economy, seconds: range('time'), kills: range('kills'), hurt: range('hurt'),
    boss: count(r => r.boss), wins: count(r => r.won), evolved: count(r => r.evolutions), evolutions: range('evolutions') };
}

function report(rows) {
  console.log('p10/median/p90; times in seconds among successes, misses counted separately. Counts per Run unless summed as bought/seen, bought/in range, Legendary bought/seen or packs completed/rung.');
  for (const cats of [...parties, 'solo', 'coop']) {
    const group = rows.filter(r => cats === r.cats || cats === (r.cats.includes('+') ? 'coop' : 'solo'));
    console.log('\n' + cats);
    for (const policy of policies) {
      const rs = group.filter(r => r.policy === policy);
      if (!rs.length) continue;
      console.log(policy, JSON.stringify(summary(rs)));
      if (parties.includes(cats) || policy === 'legacy') continue;
      console.log('minute n income damage hurt awake balance nextRandom');
      for (let i = 0; i < 30; i++) {
        const ms = rs.map(r => r.minutes[i]).filter(Boolean);
        if (!ms.length) break;
        console.log(i + 1, ms.length, ...['income', 'damage', 'hurt', 'awake', 'balance'].map(k => spread(ms.map(m => m[k]))), spread(ms.map(m => chestPrice(m.bought, false))));
      }
    }
    if (parties.includes(cats)) continue;
    const buying = group.filter(r => ['greedy', 'strategic'].includes(r.policy));
    const tiers = Object.groupBy(buying.flatMap(r => r.rewards), e => `${e.source} luck ${e.luck.toFixed(1)}`);
    console.log('reward counts', ...TIERS);
    for (const key of Object.keys(tiers).sort()) console.log(key, ...TIERS.map(t => tiers[key].filter(e => e.tier === t).length));
    for (const sample of [buying, group.filter(r => r.policy === 'endless')]) {
      const builds = sample.flatMap(r => r.loot);
      console.log('stack maxima', sample === buying ? 'normal' : 'endless', 'cats', builds.length,
        ...['fang', 'coil', 'drum', 'comet'].map(id => `${id}:${Math.max(0, ...builds.map(l => l[id] ?? 0))}`),
        'all four', builds.filter(l => l.fang && l.coil && l.drum && l.comet).length);
    }
    const pairs = group.filter(r => r.policy === 'none').map(n => [n, buying.find(s => s.policy === 'strategic' && s.cats === n.cats && s.seed === n.seed)]);
    console.log('minute paired n, strategic minus none (damage, kills), then all pairs (damage, kills; incomplete minute scores zero for that policy)');
    for (let i = 0; i < 20; i++) {
      const both = pairs.filter(([n, s]) => n.minutes[i] && s.minutes[i]);
      const delta = sample => ['damage', 'income'].map(k => spread(sample.map(([n, s]) => (s.minutes[i]?.[k] ?? 0) - (n.minutes[i]?.[k] ?? 0))));
      console.log(i + 1, both.length, ...delta(both), ...delta(pairs));
    }
  }
}

if (!isMainThread) {
  const { cats, policy, legacy } = workerData;
  const pilot = policy === 'legacy' ? (await import(legacy)).play : play;
  for (let seed = 1; seed <= (policy === 'endless' ? 3 : 20); seed++) {
    const row = policy === 'endless' ? pilot(seed, cats.split('+'), 'greedy', 1800) :
      pilot(seed, cats.split('+'), policy === 'legacy' ? 'none' : policy);
    parentPort.postMessage({ ...row, policy });
  }
} else if (process.argv.includes('--check-legacy')) {
  const dir = mkdtempSync(join(tmpdir(), 'bonk-'));
  try {
    const legacy = exportLegacy(dir);
    const { drive } = await import(legacy);
    const { newRun } = await import(new URL('../tests/sim/new-run.ts', legacy));
    for (const seed of [11, 12, 13]) {
      const run = newRun(seed, 'wallenna');
      const chest = run.discoveries.list[0];
      const [p] = run.players;
      while (!chest.done && run.time < 12 && run.phase === 'active') {
        const length = Math.hypot(chest.x - p.x, chest.z - p.z);
        run.step([{ moveX: (chest.x - p.x) / length, moveZ: (chest.z - p.z) / length, dodge: false, jump: false }]);
      }
      const reward = run.events.find(e => e.type === 'reward');
      if (!chest.done || !reward) throw new Error('Missed the automatic Chest');
      const result = drive(run, 'none');
      if (result.rewards.length) throw new Error('Legacy Upgrade counted as loot');
      console.log(seed, reward.id, result.phase, result.time);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
} else {
  const file = process.argv[2] ?? 'economy.jsonl';
  const rows = process.argv.includes('--read') ? readFileSync(file, 'utf8').trim().split('\n').map(line => JSON.parse(line)) : await measure();
  rows.sort((a, b) => parties.indexOf(a.cats) - parties.indexOf(b.cats) || policies.indexOf(a.policy) - policies.indexOf(b.policy) || a.seed - b.seed);
  if (!process.argv.includes('--read')) writeFileSync(file, rows.map(r => JSON.stringify(r)).join('\n') + '\n', { flag: 'wx' });
  report(rows);
}
