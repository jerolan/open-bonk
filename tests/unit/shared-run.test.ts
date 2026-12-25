import { expect, test } from 'vitest';
import { PlayInput } from '../../src/input/controls.ts';
import { GUEST, GuestRun, HOST, HostRun, parsePlan, type RunPlan, type Wire } from '../../src/nearby/shared-run.ts';
import { readInput, readSnapshot, writeInput, writeSnapshot } from '../../src/nearby/snapshot.ts';
import { Run } from '../../src/sim/run.ts';
import { STEP } from '../../src/sim/types.ts';

const PLAN: RunPlan = {
  id: 77,
  seed: 5,
  loadouts: [
    { cat: 'taiga', item: null, hat: null },
    { cat: 'kobe', item: null, hat: null },
  ],
  modifiers: ['espresso'],
};
const FRAME = 1000 / 60;

/** Two devices whose messages arrive when the test says so. */
function devices(plan = PLAN) {
  let now = 1000;
  const reliable = { toHost: [] as Record<string, unknown>[], toGuest: [] as Record<string, unknown>[] };
  const loose = { toHost: [] as ArrayBuffer[], toGuest: [] as ArrayBuffer[] };
  const wire = (to: 'toHost' | 'toGuest'): Wire => ({
    open: true,
    backlog: 0,
    send: (m) => void reliable[to].push(JSON.parse(JSON.stringify(m))),
    sendUpdate: (d) => void loose[to].push(d.slice().buffer),
  });
  const host = new HostRun(plan, wire('toGuest'));
  const guest = new GuestRun(plan, wire('toHost'));
  const wants = { host: new PlayInput(), guest: new PlayInput() };
  const partner = new PlayInput();
  const talk = () => {
    for (const m of reliable.toHost.splice(0)) host.read(m);
    for (const m of reliable.toGuest.splice(0)) guest.read(m);
  };
  const see = () => {
    for (const d of loose.toHost.splice(0)) host.update(d, now);
    for (const d of loose.toGuest.splice(0)) guest.update(d, now);
  };
  const step = () => {
    host.prepare(partner, now);
    host.run.step([wants.host, partner]);
    wants.host.clearPresses();
    host.collect(host.run.events);
    host.run.events.length = 0;
  };
  /** One frame on both devices. */
  const frame = (count = 1, deliver = true) => {
    for (let i = 0; i < count; i++) {
      now += FRAME;
      if (host.playing) step();
      host.tick(now);
      guest.tick(now, wants.guest);
      wants.guest.clearPresses();
      if (!deliver) continue;
      talk();
      see();
    }
  };
  host.announce();
  talk();
  return { host, guest, wants, partner, reliable, loose, talk, see, step, frame, now: () => now };
}

/** Makes the shared Experience bar overflow at the next step. */
const earnLevel = (run: Run) => {
  const [p] = run.players;
  run.gems.push({ x: p.x, y: p.y, z: p.z, value: Math.ceil(run.experienceNeeded), age: 1, target: -1 });
};

const toLevelUp = (d: ReturnType<typeof devices>) => {
  earnLevel(d.host.run);
  for (let i = 0; i < 120 && d.host.run.phase === 'active'; i++) d.frame();
  d.frame(20);
  expect([d.host.run.phase, d.guest.run.phase]).toEqual(['levelup', 'levelup']);
};

test('the plan of a Run survives the trip, and nonsense is refused', () => {
  const { id: run, ...rest } = PLAN;
  const m = JSON.parse(JSON.stringify({ t: 'run', run, ...rest })) as Record<string, unknown>;
  expect(parsePlan(m)).toEqual(PLAN);
  for (const wrong of [{ run: -1 }, { seed: 'x' }, { loadouts: [PLAN.loadouts[0]] }, { loadouts: [{ cat: 'dog', item: null, hat: null }, PLAN.loadouts[1]] }, { modifiers: ['god'] }, { modifiers: null }])
    expect(parsePlan({ ...m, ...wrong }), JSON.stringify(wrong)).toBeNull();
});

test('a snapshot of a crowded late Run shows the Guest the same world', () => {
  const source = new Run({ seed: 9, players: [{ character: 'taiga' }, { character: 'kobe' }], modifiers: [] });
  for (const p of source.players) Object.assign(p, { maxHp: 1e6, hp: 1e6 });
  source.time = 14 * 60;
  const still = new PlayInput();
  for (let i = 0; i < 40 / STEP; i++) {
    for (const p of source.players) p.hp = p.stats.maxHp;
    source.step([still, still]);
    if (source.phase === 'levelup') source.offers.forEach((o, player) => o.picked < 0 && source.choose(player, 0));
  }
  expect(source.enemies.length).toBeGreaterThan(50);
  const data = writeSnapshot(source, { run: 1, seq: 1, news: [], sparks: source.events.slice(0, 64) });
  // Must fit in one message on every browser.
  expect(data.byteLength).toBeLessThan(16_000);

  const d = devices({ ...PLAN, id: 1 });
  d.guest.update(data.slice().buffer, 2000);
  const { run } = d.guest;
  expect(run).toMatchObject({ phase: source.phase, time: source.time, xp: source.xp, level: source.level, kills: source.kills, currency: source.currency });
  expect(run.enemies.map((e) => e.type)).toEqual(source.enemies.map((e) => e.type));
  run.enemies.forEach((e, i) => {
    expect(Math.hypot(e.x - source.enemies[i].x, e.z - source.enemies[i].z)).toBeLessThan(0.01);
  });
  expect(run.gems).toHaveLength(source.gems.length);
  expect(run.shots.map((s) => s.look)).toEqual(source.shots.map((s) => s.look));
  run.players.forEach((p, i) => {
    const real = source.players[i];
    expect(p.weapons.map(({ id, level, evolution }) => [id, level, evolution])).toEqual(real.weapons.map(({ id, level, evolution }) => [id, level, evolution]));
    expect([p.passives, p.loot, p.stats]).toEqual([real.passives, real.loot, real.stats]);
    expect(p.hp).toBeCloseTo(real.hp, 2);
  });
  expect(run.discoveries.list.map(({ id, kind, done }) => [id, kind, done])).toEqual(source.discoveries.list.map(({ id, kind, done }) => [id, kind, done]));
});

test('damaged and foreign messages change nothing', () => {
  const { host, guest } = devices();
  const good = writeSnapshot(host.run, { run: PLAN.id, seq: 9, news: [], sparks: [] });
  for (const bad of [new Uint8Array(), good.slice(0, 40), new Uint8Array([...good, 0]), new Uint8Array(good.length).fill(255)]) {
    expect(readSnapshot(bad.slice().buffer)).toBeNull();
    guest.update(bad.slice().buffer, 1);
  }
  host.run.time = 50;
  guest.update(writeSnapshot(host.run, { run: 78, seq: 9, news: [], sparks: [] }).buffer, 1);
  expect(guest.run.time).toBe(0);
  const input = writeInput({ run: PLAN.id, seq: 1, stretch: 1, news: 0, moveX: Number.NaN, moveZ: 3, jumps: 0, dodges: 0 });
  // Whatever a device claims, nobody walks faster than a full stick.
  expect(readInput(input.buffer)).toMatchObject({ moveX: 0, moveZ: 1 });
});

test('a picture that cannot be true is refused as a whole', () => {
  const picture = (change: (run: Run) => void, sparks: Run['events'] = []) => {
    const { host } = devices();
    change(host.run);
    return readSnapshot(writeSnapshot(host.run, { run: PLAN.id, seq: 9, news: [], sparks }).buffer);
  };
  const cards = [{ id: 'claws' as const, level: 2 }];
  const offer = (picked: number, options = cards) => ({ picked, options });
  expect(picture((run) => Object.assign(run, { phase: 'levelup', offers: [offer(-1), offer(0)] }))).not.toBeNull();
  expect(picture(() => {}, [{ type: 'dodge', player: 1 }])).not.toBeNull();
  const wrong: [string, ReturnType<typeof picture>][] = [
    ['a third player', picture(() => {}, [{ type: 'dodge', player: 2 }])],
    ['no player', picture((run) => (run.players as unknown[]).pop())],
    ['no offers', picture((run) => (run.phase = 'levelup'))],
    ['one offer', picture((run) => Object.assign(run, { phase: 'levelup', offers: [offer(-1)] }))],
    ['no cards', picture((run) => Object.assign(run, { phase: 'levelup', offers: [offer(-1), offer(-1, [])] }))],
    ['a card that is not there', picture((run) => Object.assign(run, { phase: 'levelup', offers: [offer(-1), offer(1)] }))],
    ['time before the start', picture((run) => (run.time = -1))],
    ['more time than anyone has', picture((run) => (run.time = 1e300))],
  ];
  for (const [what, read] of wrong) expect(read, what).toBeNull();
});

test('each player moves, jumps and dodges only their own cat', () => {
  const d = devices();
  d.frame(5);
  const start = d.host.run.players.map(({ x, z }) => ({ x, z }));
  d.wants.host.moveX = 1;
  d.wants.guest.moveZ = 1;
  d.frame(30);
  const [a, b] = d.host.run.players;
  expect([a.x - start[HOST].x > 1, Math.abs(a.z - start[HOST].z) < 0.5]).toEqual([true, true]);
  expect([Math.abs(b.x - start[GUEST].x) < 0.5, b.z - start[GUEST].z > 1]).toEqual([true, true]);
  d.wants.guest.jump = true;
  d.frame(8);
  expect([a.grounded, b.grounded]).toEqual([true, false]);
  d.wants.guest.dodge = true;
  d.frame(4);
  expect([a.dodgeTime > 0, b.dodgeTime > 0]).toEqual([false, true]);
  // The Guest sees both, a moment later.
  d.frame(3);
  d.guest.run.players.forEach((p, i) => {
    expect(Math.hypot(p.x - d.host.run.players[i].x, p.z - d.host.run.players[i].z)).toBeLessThan(1.5);
  });
});

test('the world of the Guest never moves on its own', () => {
  const d = devices();
  d.wants.guest.moveX = 1;
  d.frame(10, false);
  expect(d.guest.run.time).toBe(0);
  expect(d.guest.run.players[GUEST]).toMatchObject({ x: new Run({ seed: 5, players: [{ character: 'taiga' }, { character: 'kobe' }], modifiers: [] }).players[GUEST].x });
});

test('late, repeated and reordered snapshots cannot turn time back', () => {
  const d = devices();
  d.frame(40, false);
  const [first, ...later] = d.loose.toGuest;
  const last = later.at(-1)!;
  d.guest.update(last, 2000);
  const { time } = d.guest.run;
  expect(time).toBeGreaterThan(0.3);
  for (const old of [first, ...later]) d.guest.update(old, 2100);
  expect(d.guest.run.time).toBe(time);
  expect(d.guest.traffic).toMatchObject({ received: 1, ignored: later.length + 1 });
});

test('a press counts once, whatever happens to the messages', () => {
  const d = devices();
  d.frame(5);
  d.wants.guest.dodge = true;
  d.frame(3, false);
  // The first message about it is lost and the others arrive twice, in the wrong order.
  const [, ...sent] = d.loose.toHost.splice(0);
  let dodges = 0;
  for (const m of [...sent].reverse().concat(sent)) {
    d.host.update(m, d.now());
    d.host.prepare(d.partner, d.now());
    dodges += +d.partner.dodge;
  }
  expect(sent.length).toBeGreaterThan(1);
  expect(dodges).toBe(1);
});

test('a Guest who goes silent stops walking, and then the Run waits', () => {
  const d = devices();
  d.wants.guest.moveX = 1;
  d.frame(5);
  d.host.prepare(d.partner, d.now() + 100);
  expect(d.partner.moveX).toBeCloseTo(1);
  d.host.prepare(d.partner, d.now() + 400);
  expect(d.partner.moveX).toBe(0);
  expect([d.host.silent(d.now() + 1000), d.host.silent(d.now() + 2000)]).toEqual([false, true]);
  expect([d.guest.silent(d.now() + 1000), d.guest.silent(d.now() + 2000)]).toEqual([false, true]);
});

test('news arrives once and in order over a connection that loses half of everything', () => {
  const d = devices();
  const told: string[] = [];
  d.host.collect([{ type: 'wave', what: 'bunnies' }]);
  for (let i = 0; i < 200; i++) {
    if (i === 60) d.host.collect([{ type: 'levelup', level: 2 }, { type: 'downed', player: 1 }]);
    d.frame(1, false);
    d.talk();
    if (i % 2) d.loose.toGuest.length = d.loose.toHost.length = 0;
    d.see();
    for (const e of d.guest.run.events.splice(0)) if (['wave', 'levelup', 'downed'].includes(e.type)) told.push(e.type);
  }
  expect(told).toEqual(['wave', 'levelup', 'downed']);
});

test('either player pauses for both, and only two yeses go on', () => {
  for (const who of ['host', 'guest'] as const) {
    const d = devices();
    d.wants.guest.moveX = 1;
    d.frame(10);
    d[who].interrupt();
    d.frame(3);
    const { time } = d.host.run;
    expect([d.host.playing, d.guest.playing]).toEqual([false, false]);
    d.wants.guest.dodge = d.wants.guest.jump = true;
    d.frame(30);
    d.host.setReady(true);
    d.frame(5);
    expect([d.host.ready, d.guest.ready, d.host.paused]).toEqual([[true, false], [true, false], true]);
    expect(d.host.run.time).toBe(time);
    d.wants.guest.moveX = 0;
    d.guest.setReady(true);
    d.frame(2);
    expect([d.host.playing, d.guest.playing]).toEqual([true, true]);
    d.frame(5);
    // Nothing that was pressed while waiting is made up for.
    expect(d.host.run.players[GUEST]).toMatchObject({ grounded: true, dodgeTime: 0, moving: false });
    expect(d.host.run.time).toBeGreaterThan(time);
  }
});

test('a yes from before another interruption does not count', () => {
  const d = devices();
  d.frame(5);
  d.guest.interrupt();
  d.frame();
  d.host.setReady(true);
  d.guest.setReady(true);
  // The Host is interrupted before the Guest's answer arrives.
  d.host.interrupt();
  d.talk();
  d.talk();
  expect(d.host.paused).toBe(true);
  expect(d.host.ready[HOST]).toBe(false);
  // Both go on and are interrupted again: the old answer belongs to another stretch.
  const late = { t: 'ready', run: PLAN.id, stretch: d.host.stretch, ready: true };
  d.host.setReady(true);
  expect(d.host.playing).toBe(true);
  d.host.interrupt();
  d.host.setReady(true);
  d.host.read(late);
  expect(d.host.paused).toBe(true);
});

test('both choose one Upgrade each, and time waits for the slower one', () => {
  const d = devices();
  toLevelUp(d);
  const { time, level } = d.host.run;
  expect(d.guest.run.offers).toEqual(d.host.run.offers);
  expect(d.guest.choose(1)).toBe(true);
  // Shown as chosen at once, also when an older picture arrives.
  d.see();
  expect(d.guest.run.offers[GUEST].picked).toBe(1);
  expect(d.guest.choose(0)).toBe(false);
  d.frame(30);
  expect(d.host.run.offers.map((o) => o.picked)).toEqual([-1, 1]);
  expect(d.guest.run.offers.map((o) => o.picked)).toEqual([-1, 1]);
  expect(d.host.run.time).toBe(time);
  expect(d.host.choose(0)).toBe(true);
  d.wants.guest.dodge = true;
  d.frame(10);
  expect([d.host.run.phase, d.guest.run.phase]).toEqual(['active', 'active']);
  expect(d.host.run.level).toBe(level);
  expect(d.host.run.time).toBeGreaterThan(time);
});

test('stale, repeated and forged choices do nothing', () => {
  const d = devices();
  toLevelUp(d);
  const { level } = d.host.run;
  const pick = (more: object) => d.host.read({ t: 'pick', run: PLAN.id, level, index: 0, ...more });
  const picked = () => d.host.run.offers.map((o) => o.picked);
  for (const wrong of [{ level: level - 1 }, { level: level + 1 }, { run: 3 }, { index: 9 }, { index: -1 }, { index: '0' }]) pick(wrong);
  expect(picked()).toEqual([-1, -1]);
  // A Guest can only ever choose for the Guest.
  pick({ player: HOST });
  pick({ index: 2 });
  expect(picked()).toEqual([-1, 0]);
  // The same choice again after the next Level-up began does not answer that one.
  d.host.choose(0);
  d.frame(5);
  toLevelUp(d);
  pick({});
  expect(picked()).toEqual([-1, -1]);
});

test('a finished Run goes on only when the Host says so', () => {
  const d = devices();
  d.host.run.phase = 'victory';
  d.frame(20);
  expect(d.guest.run.phase).toBe('victory');
  d.host.read({ t: 'endless', run: PLAN.id });
  expect(d.host.run.phase).toBe('victory');
  d.host.continueEndless();
  d.frame(20);
  expect(d.guest.run).toMatchObject({ phase: 'active', endless: true });
});

test('a Guest who went away before Endless Mode is waited for', () => {
  const d = devices();
  d.host.run.phase = 'victory';
  d.frame(20);
  d.guest.interrupt();
  d.frame(5);
  d.host.continueEndless();
  d.frame(20);
  expect([d.host, d.guest].map((side) => [side.run.phase, side.paused])).toEqual([['active', true], ['active', true]]);
  expect(d.host.run.time).toBe(0);
  for (const side of [d.host, d.guest]) side.setReady(true);
  d.frame(20);
  expect(d.guest.run.time).toBeGreaterThan(0);
});

test('the result arrives before the goodbye, even when every other snapshot is lost', () => {
  const sent: (Record<string, unknown> | ArrayBuffer)[] = [];
  const wire: Wire = {
    open: true,
    backlog: 1e6,
    send: (m) => void sent.push(m),
    sendUpdate: (data, surely) => void (surely && sent.push(data.slice().buffer)),
  };
  const host = new HostRun(PLAN, wire);
  const guest = new GuestRun(PLAN, { open: true, backlog: 0, send: () => {}, sendUpdate: () => {} });
  host.announce();
  host.tick(1000);
  const { run } = host;
  Object.assign(run, { time: 1230, phase: 'victory' });
  run.waves.bossesBeaten = 1;
  host.tick(1016);
  const { length } = sent;
  for (let now = 1032; now < 3000; now += 16) host.tick(now);
  // Only what changes the screen is worth repeating.
  expect(sent).toHaveLength(length);
  host.quit();
  for (const m of sent) {
    if (m instanceof ArrayBuffer) guest.update(m, 1100);
    else guest.read(m);
  }
  expect(guest.over).toBe(true);
  expect(guest.run).toMatchObject({ phase: 'victory', time: 1230 });
  expect(guest.run.waves.bossesBeaten).toBe(1);
});

test('either player ends the Run for both, but never another Run', () => {
  const d = devices();
  d.host.read({ t: 'over', run: 3 });
  expect(d.host.over).toBe(false);
  d.guest.quit();
  d.talk();
  expect([d.host.over, d.host.playing]).toEqual([true, false]);
});

test('a revival and the end of the Run are decided by the Host and seen by both', () => {
  const d = devices();
  d.frame(5);
  const [a, b] = d.host.run.players;
  Object.assign(b, { downed: true, hp: 0, downs: 1, x: a.x + 1, z: a.z });
  // Whatever a Downed player presses, it moves nobody.
  Object.assign(d.wants.guest, { moveX: 1, dodge: true, jump: true });
  const { x } = b;
  d.frame(60);
  expect(d.guest.run.players[GUEST]).toMatchObject({ downed: true });
  expect(d.guest.run.players[GUEST].revival).toBeGreaterThan(0.2);
  expect(b.x).toBeCloseTo(x);
  d.frame(150);
  expect(d.guest.run.players[GUEST].downed).toBe(false);
  for (const p of [a, b]) Object.assign(p, { downed: true, hp: 0, downs: 1 });
  d.frame(5);
  expect([d.host.run.phase, d.guest.run.phase]).toEqual(['defeat', 'defeat']);
});

test('the boss and its attacks look the same to both, and beating it wins for both', () => {
  const d = devices();
  const boss = d.host.run.spawnEnemy('vacuum', 9, 0);
  const seen = new Set<string>();
  for (let i = 0; i < 60 * 12; i++) {
    for (const p of d.host.run.players) p.hp = p.stats.maxHp;
    d.frame();
    if (d.host.run.phase === 'levelup') for (const side of [d.host, d.guest]) side.choose(0);
    const theirs = d.guest.run.boss!;
    expect(theirs.maxHp).toBeCloseTo(boss.maxHp, 0);
    expect(Math.hypot(theirs.x - boss.x, theirs.z - boss.z)).toBeLessThan(2);
    seen.add(theirs.act);
  }
  expect(seen.size).toBeGreaterThan(2);
  expect(d.guest.run.modifiers).toEqual(['espresso']);
  d.host.run.hurtEnemy(boss, 1e9, d.host.run.players[HOST], 1, 0, 0);
  d.frame(5);
  expect([d.host.run.phase, d.guest.run.phase]).toEqual(['victory', 'victory']);
  expect(d.guest.run.waves.bossesBeaten).toBe(1);
});

/** Each player at a Random Chest of their own, without enemies, and with this much to spend together. */
function atChests(currency: number) {
  const d = devices();
  const { run } = d.host;
  const chests = run.discoveries.list.filter((c) => c.chest?.name === 'Random Chest').slice(0, 2);
  run.players.forEach((p, i) => Object.assign(p, { x: chests[i].x, y: chests[i].y, z: chests[i].z }));
  const quiet = (count: number, deliver = true) => {
    for (let i = 0; i < count; i++) {
      run.enemies.length = 0;
      d.frame(1, deliver);
    }
  };
  quiet(3);
  run.currency = currency;
  quiet(3);
  /** The Guest presses Buy at whatever their own screen says. */
  const guestBuys = () => {
    const offer = d.guest.run.discoveries.offer(d.guest.run.players[GUEST])!;
    d.guest.buy(offer);
    return offer.price;
  };
  const state = () => ({ currency: run.currency, purchases: run.purchases, opened: chests.map((c) => c.done), loot: run.players.map((p) => ({ ...p.loot })) });
  return { ...d, quiet, guestBuys, state };
}

test('the Guest never pays more than the price they saw, and a refused press costs nothing', () => {
  const play = (stale: boolean) => {
    const d = atChests(199);
    const seen = d.guest.run.discoveries.offer(d.guest.run.players[GUEST])!;
    expect([seen.price, d.host.run.discoveries.offer(d.host.run.players[HOST])!.price]).toEqual([70, 70]);
    d.wants.host.buy = true;
    d.quiet(1, false);
    const first = d.state();
    expect(first).toMatchObject({ currency: 129, purchases: 1, opened: [true, false] });
    // The snapshot with the new price is still on its way, but the press is not.
    if (stale) for (let i = 0; i < 3; i++) expect(d.guestBuys()).toBe(70);
    d.talk();
    d.quiet(5, false);
    expect(d.state()).toEqual(first);
    // The new price arrives, and buys nothing on its own.
    d.quiet(10);
    expect(d.state()).toEqual(first);
    expect(d.guest.run.currency).toBe(129);
    for (let i = 0; i < 3; i++) if (d.guest.run.discoveries.offer(d.guest.run.players[GUEST])) expect(d.guestBuys()).toBe(129);
    d.quiet(10);
    expect(d.state()).toMatchObject({ currency: 0, purchases: 2, opened: [true, true] });
    expect(d.guest.run.players.map((p) => p.loot)).toEqual(d.host.run.players.map((p) => p.loot));
    expect(d.guest.run.purchases).toBe(2);
    return d.state().loot;
  };
  // The refused presses did not use up any luck either.
  expect(play(true)).toEqual(play(false));
});

test('both pressing at once spends once, and the other needs a new press', () => {
  const d = atChests(500);
  d.wants.host.buy = true;
  d.guestBuys();
  d.talk();
  d.quiet(10);
  expect(d.state()).toMatchObject({ currency: 430, purchases: 1, opened: [true, false] });
  d.guestBuys();
  d.quiet(10);
  expect(d.state()).toMatchObject({ currency: 301, purchases: 2, opened: [true, true] });
});

test('an order the shared rules refuse takes nothing', () => {
  const d = atChests(69);
  const before = d.state();
  d.guestBuys();
  d.quiet(5);
  expect(d.state()).toEqual(before);
  d.host.run.currency = 1000;
  d.quiet(5);
  const { chest, price } = d.guest.run.discoveries.offer(d.guest.run.players[GUEST])!;
  const other = d.host.run.discoveries.list.find((c) => c.chest && c.id !== chest.id)!;
  for (const forged of [{ chest: other, price }, { chest, price: 1 }, { chest, price: -price }, { chest: { id: 999 }, price }]) d.guest.buy(forged);
  d.quiet(5);
  // An order from before a pause is no longer meant.
  d.guest.buy({ chest, price });
  d.guest.interrupt();
  d.quiet(5);
  for (const side of [d.host, d.guest]) side.setReady(true);
  d.quiet(5);
  expect(d.host.playing).toBe(true);
  expect(d.state()).toEqual({ ...before, currency: 1000 });
});

/** The connection breaks: what was on its way is gone, and both devices notice. */
const cut = (d: ReturnType<typeof devices>) => {
  for (const pipe of [d.reliable, d.loose]) pipe.toHost.length = pipe.toGuest.length = 0;
  d.host.detach();
  d.guest.detach();
};
const goOn = (d: ReturnType<typeof devices>) => {
  d.host.announce();
  d.talk();
  d.guest.setReady(true);
  d.host.setReady(true);
  d.frame(2);
};

test('a broken connection stops the Run, and the same two go on where it stood', () => {
  const d = devices();
  d.wants.guest.moveX = 1;
  d.wants.guest.jump = true;
  d.frame(30);
  // Old intent that somehow survives the break.
  const old = writeInput({ run: PLAN.id, seq: 9000, stretch: d.guest.stretch, news: 0, moveX: 1, moveZ: 0, jumps: 9, dodges: 9 });
  cut(d);
  const { time } = d.host.run;
  const [, hurt] = d.host.run.players.map((p) => ({ x: p.x, hp: p.hp }));
  d.frame(300, false);
  expect(d.host.run.time).toBe(time);
  expect([d.host.playing, d.guest.playing]).toEqual([false, false]);
  for (const pipe of [d.reliable, d.loose]) pipe.toHost.length = pipe.toGuest.length = 0;

  d.wants.guest.moveX = 0;
  d.host.announce();
  d.host.setReady(true);
  d.frame(5);
  expect(d.host.run.time).toBe(time);
  d.host.update(old.slice().buffer, d.now());
  d.guest.setReady(true);
  d.frame(10);
  expect([d.host.playing, d.guest.playing]).toEqual([true, true]);
  expect(d.host.run.time).toBeGreaterThan(time);
  expect(d.host.run.players[GUEST].x).toBeCloseTo(hurt.x, 0);
  expect(d.host.run.players[GUEST].hp).toBe(hurt.hp);
});

test('a Level-up survives a broken connection, and a choice the Host never got is open again', () => {
  const d = devices();
  toLevelUp(d);
  const { level } = d.host.run;
  const before = structuredClone(d.host.run.offers);
  d.guest.choose(1);
  d.host.choose(0);
  cut(d);
  goOn(d);
  d.frame(20);
  expect([d.host.run.phase, d.guest.run.phase]).toEqual(['levelup', 'levelup']);
  expect(d.guest.run.offers.map((o) => o.picked)).toEqual([0, -1]);
  expect(d.guest.run.offers[GUEST].options).toEqual(before[GUEST].options);
  expect(d.guest.choose(2)).toBe(true);
  d.frame(5);
  expect([d.host.run.phase, d.host.run.level]).toEqual(['active', level]);
  expect(d.host.playing).toBe(true);
});

test('a Guest whose page was reloaded sees the same Run, Build and cat', () => {
  const d = devices();
  toLevelUp(d);
  d.host.choose(0);
  d.guest.choose(0);
  d.frame(60);
  cut(d);
  const wire: Wire = { open: true, backlog: 0, send: (m) => void d.reliable.toHost.push(m), sendUpdate: (x) => void d.loose.toHost.push(x.slice().buffer) };
  const back = new GuestRun(parsePlan(JSON.parse(JSON.stringify({ ...PLAN, run: PLAN.id })) as Record<string, unknown>)!, wire);
  back.paused = true;
  d.host.announce();
  for (const m of d.reliable.toGuest.splice(0)) back.read(m);
  d.host.tick(d.now() + 1000);
  for (const data of d.loose.toGuest.splice(0)) back.update(data, d.now() + 1000);
  const build = (run: Run) => run.players.map(({ character, weapons, passives, loot, stats }) => ({ character, weapons: weapons.map(({ id, level }) => [id, level]), passives, loot, stats }));
  expect(build(back.run)).toEqual(build(d.host.run));
  expect(back.run).toMatchObject({ time: d.host.run.time, level: 2, phase: 'active' });
  back.setReady(true);
  d.host.setReady(true);
  for (const m of d.reliable.toHost.splice(0)) d.host.read(m);
  for (const m of d.reliable.toGuest.splice(0)) back.read(m);
  expect([d.host.playing, back.playing]).toEqual([true, true]);
  // It counts its messages from one again, and is still heard.
  const push = new PlayInput();
  push.moveX = 1;
  back.tick(d.now() + 1100, push);
  d.see();
  d.host.prepare(d.partner, d.now());
  expect(d.partner.moveX).toBe(1);
});
