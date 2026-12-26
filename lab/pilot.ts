import { Run } from '../src/sim/run.ts';
import { IDLE, type CharacterId, type Player, type PlayerInput } from '../src/sim/types.ts';
import { chestPrice } from '../src/sim/loot.ts';

export type Policy = 'none' | 'idle' | 'strategic' | 'greedy';
const priority = [
  'fortune', 'meteors', 'tornado', 'catnip', 'post', 'tuna', 'amulet', 'bell', 'paws', 'slam', 'claws',
  'springs', 'zoomies', 'yarn', 'jabs', 'hairball', 'whiskers', 'copycat', 'hiss', 'snack', 'boo', 'shiny',
];
export type Action = PlayerInput[] | number[];

/** Which of the offered Upgrades the pilot takes. */
export function prefer(options: readonly { id: string }[]): number {
  const ranks = options.map(o => {
    const rank = priority.indexOf(o.id);
    return rank < 0 ? priority.length : rank;
  });
  return ranks.indexOf(Math.min(...ranks));
}

/** The rules of that Run. The original game, which `economy.mjs` also drives, has no balance of its own. */
const priceIn = (run: Run, bought: number, legendary: boolean) => chestPrice(bought, legendary, run.balance?.economy);

function steerCat(run: Run, p: Player, tick: number, policy: Policy, seenChests: Set<number>, seenLegendary: Set<number>): PlayerInput {
  if (p.downed) return IDLE;
  const distance = (d: { x: number; z: number }) => Math.hypot(d.x - p.x, d.z - p.z);
  const nearby = run.discoveries.list.filter(d => !d.done && d.chest && distance(d) <= 38).sort((a, b) => distance(a) - distance(b));
  for (const d of nearby) {
    seenChests.add(d.id);
    if (d.chest!.name === 'Legendary Chest') seenLegendary.add(d.id);
  }
  if (policy === 'idle') return IDLE;

  const price = priceIn(run, run.purchases, false);
  const crown = nearby.find(d => d.chest!.name === 'Legendary Chest');
  const save = policy === 'strategic' && crown && distance(crown) < 26;
  const target = policy === 'none' ? undefined : save ? crown : nearby.find(d =>
    distance(d) <= (policy === 'greedy' ? 38 : 30) && run.currency >= priceIn(run, run.purchases, d.chest!.name === 'Legendary Chest'));

  const ally = run.players.find(other => other.downed);
  const a = Math.atan2(p.z, p.x) + 0.42;
  const radius = run.time < 130 ? 4 : 9 + 2 * Math.sin(run.time / 9);
  // Scout for another beam once the next Chest is affordable.
  const scout = policy !== 'none' && run.currency >= price && !save;
  const route = scout ? run.world.landmarks[1 + Math.floor(run.time / 15) % (run.world.landmarks.length - 1)] :
    { x: radius * Math.cos(a), z: radius * Math.sin(a) };
  const goal = ally ?? (target && (!save || run.currency >= priceIn(run, run.purchases, true)) ? target : route);

  const length = Math.max(1, distance(goal));
  const heading = Math.atan2(goal.z - p.z, goal.x - p.x);
  const blocked = (angle: number) => run.world.obstacles.some(o =>
    (o.x - p.x - 1.6 * Math.cos(angle)) ** 2 + (o.z - p.z - 1.6 * Math.sin(angle)) ** 2 < (o.radius + 0.6) ** 2);
  const steer = (target || scout) && blocked(heading) ? heading + (blocked(heading + 1) ? -1.2 : 1) : heading;
  const danger = run.enemies.some(e => distance(e) < 3);
  return {
    moveX: steer === heading ? (goal.x - p.x) / length : Math.cos(steer),
    moveZ: steer === heading ? (goal.z - p.z) / length : Math.sin(steer),
    dodge: !ally && danger && p.dodgeCooldown <= 0,
    jump: p.grounded && tick % 96 === 0,
    buy: !!target && distance(target) <= 2 && !run.discoveries.offer(p)?.reason,
  };
}

export function play(seed: number, cats: CharacterId[], policy: Policy, limit = Infinity) {
  return drive(new Run({ seed, players: cats.map((character) => ({ character })) }), policy, limit);
}

export function drive(run: Run, policy: Policy, limit = Infinity, record?: (a: Action) => void, endless = Number.isFinite(limit)) {
  const { seed } = run;
  const cats = run.players.map(p => p.character);
  const seenChests = new Set<number>();
  const seenLegendary = new Set<number>();
  const inRange = new Set<number>();
  const rewards: { source: string; luck: number; tier: string; time: number }[] = [];
  const minutes: { income: number; damage: number; hurt: number; awake: number; balance: number; bought: number }[] = [];
  let first: number | null = null;
  let boughtAt: number | null = null;
  let hurt = 0, spend = 0, legendary = 0, gongs = 0, packs = 0, awake = 0;
  let lastKills = 0, lastDamage = 0, lastHurt = 0;
  let inputs: PlayerInput[] = [];
  const damage = () => Math.round(run.players.reduce((sum, p) => sum + p.damageDealt, 0));
  for (let tick = 0; tick < limit * 60; tick++) {
    if (run.phase === 'victory' && endless && run.canContinue) run.continueEndless();
    while (run.phase === 'levelup') {
      const choices = run.offers.map(({ options }) => prefer(options));
      record?.(choices);
      choices.forEach((choice, i) => run.choose(i, choice));
    }
    if (run.phase !== 'active') break;
    if (tick % 12 === 0) {
      // Reconsider every 200 ms; orbit the meadow and peel off for nearby targets.
      inputs = run.players.map(p => steerCat(run, p, tick, policy, seenChests, seenLegendary));
    } else if (tick % 12 === 1) {
      inputs = inputs.map(({ moveX, moveZ }) => ({ ...IDLE, moveX, moveZ }));
    }
    record?.(inputs);
    // Offers exist only on the paid-Chest tree. Count even a brief pass between decisions.
    let quote: ReturnType<typeof run.discoveries.offer>;
    for (const p of run.players) {
      const offer = run.discoveries.offer?.(p);
      if (!offer) continue;
      inRange.add(offer.chest.id);
      seenChests.add(offer.chest.id);
      if (offer.name === 'Legendary Chest') seenLegendary.add(offer.chest.id);
      if (inputs[p.id].buy && !offer.reason) quote ??= offer;
    }
    run.step(inputs);
    if (first === null && run.currency >= priceIn(run, 0, false)) first = Math.round(run.time);
    if (quote?.chest.done) {
      boughtAt ??= Math.round(run.time);
      spend += quote.price;
      if (quote.name === 'Legendary Chest') legendary++;
    }
    for (const e of run.events) {
      if (e.type === 'hurt') hurt += e.amount;
      if (e.type === 'discovery' && e.what === 'gong') gongs++;
      if (e.type === 'discovery' && e.what === 'pack-beaten') packs++;
      if (e.type === 'reward' && quote) rewards.push({ source: quote.name, luck: run.players[e.player].stats.luck, tier: e.item.rarity, time: Math.round(run.time) });
    }
    run.events.length = 0;
    if (tick % 60 === 59) awake += run.enemies.filter(e => !e.asleep).length;
    if (tick % 3600 === 3599) {
      minutes.push({ income: run.kills - lastKills, damage: damage() - lastDamage, hurt: Math.round(hurt - lastHurt), awake: Math.round(awake / 60), balance: run.currency, bought: run.purchases });
      lastKills = run.kills;
      lastDamage = damage();
      lastHurt = hurt;
      awake = 0;
    }
  }
  return { seed, cats: cats.join('+'), policy, first, boughtAt, spend, bought: run.purchases, seenChests: seenChests.size, inRange: inRange.size, seenLegendary: seenLegendary.size, legendary, gongs, packs,
    time: Math.round(run.time), phase: run.phase, boss: !!run.boss || run.waves.bossesBeaten > 0, won: run.waves.bossesBeaten, kills: run.kills, hurt: Math.round(hurt), damage: damage(),
    evolutions: run.players.flatMap(p => p.weapons.filter(w => w.evolution)).length, loot: run.players.map(p => p.loot), rewards, minutes };
}
