import type { PlayInput } from '../input/controls.ts';
import type { Loadout } from '../save.ts';
import { MODIFIERS } from '../sim/content.ts';
import { Run } from '../sim/run.ts';
import type { ModifierId, RunEvent } from '../sim/types.ts';
import { parseLoadout } from './lobby.ts';
import { applySnapshot, MOST_NEWS, MOST_SPARKS, readInput, readSnapshot, writeInput, writeSnapshot, type InputMessage } from './snapshot.ts';

type Message = { t: string } & Record<string, unknown>;

/** The part of a connection that a shared Run needs. */
export interface Wire {
  readonly open: boolean;
  /** Bytes that could not leave yet. */
  readonly backlog: number;
  /** Arrives once and in order. */
  send(message: Message): void;
  /** Arrives late, twice, out of order or never, unless it must arrive `surely`: then like a message. */
  sendUpdate(data: Uint8Array<ArrayBuffer>, surely?: boolean): void;
}

/** Everything both sides need to set up the same Run. */
export interface RunPlan {
  id: number;
  seed: number;
  /** The Host's comes first. */
  loadouts: readonly Loadout[];
  modifiers: readonly ModifierId[];
}

const isCount = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;

export function parsePlan(m: Record<string, unknown>): RunPlan | null {
  const { run: id, seed, loadouts, modifiers } = m;
  if (!isCount(id) || !Number.isSafeInteger(seed) || !Array.isArray(loadouts) || loadouts.length !== 2 || !Array.isArray(modifiers)) return null;
  const chosen = loadouts.map((l: unknown) => (typeof l === 'object' && l ? parseLoadout(l as Record<string, unknown>) : null));
  if (!chosen.every((l) => l !== null) || !modifiers.every((id) => typeof id === 'string' && Object.hasOwn(MODIFIERS, id))) return null;
  return { id, seed: seed as number, loadouts: chosen, modifiers: modifiers as ModifierId[] };
}

export const HOST = 0;
export const GUEST = 1;

/** Without news from the other side for this long, play waits for it. */
const SILENCE_MS = 1500;
/** A thumb that was last heard of this long ago no longer counts as pushing. */
const STALE_MS = 300;
const INPUT_MS = 15;
const SNAPSHOT_MS = 30;
/** While nothing moves, now and then is enough. */
const IDLE_MS = 200;
/** Above this many waiting bytes, a snapshot would only arrive late. */
const MAX_BACKLOG = 48_000;

/** What must reach the Guest even over a bad connection. The rest is only for show. */
const NEWS = new Set<RunEvent['type']>(['wave', 'levelup', 'evolved', 'discovery', 'reward', 'downed', 'revived']);

/**
 * One Run on two devices. The Host's Run is the only one that takes steps; the Guest's
 * is a picture of it. Play happens in stretches: each pause, Level-up or victory ends
 * one, and whatever a player meant for an earlier stretch no longer counts.
 */
abstract class Shared {
  abstract readonly seat: typeof HOST | typeof GUEST;
  readonly run: Run;
  paused = false;
  ready = [false, false];
  /** Somebody ended the Run on purpose. */
  over = false;
  stretch = 1;
  /** When the other side was last heard in this stretch, or 0 at its start. */
  protected heard = 0;
  protected seq = 0;
  protected lastSeq = 0;
  protected sentAt = 0;
  readonly traffic = { sent: 0, received: 0, ignored: 0, largest: 0 };

  constructor(
    readonly plan: RunPlan,
    protected readonly wire: Wire,
  ) {
    const { seed, loadouts, modifiers } = plan;
    this.run = new Run({ seed, modifiers, players: loadouts.map(({ cat, item }) => ({ character: cat, item })) });
  }

  get playing(): boolean {
    return !this.paused && !this.over && this.run.phase === 'active';
  }

  /** There is nothing left to play, unless the Host goes on into Endless Mode. */
  get finished(): boolean {
    return this.run.phase === 'defeat' || this.run.phase === 'victory';
  }

  /** The connection broke. The Run stands still until the same two players are back and ready. */
  detach(): void {
    this.paused = true;
    this.ready = [false, false];
    this.heard = 0;
    // The next connection may lead to a page that starts counting anew. Nothing old comes through it.
    this.lastSeq = 0;
  }

  /** Whether play goes on without a word from the other side. */
  silent(now: number): boolean {
    if (!this.playing) return false;
    this.heard ||= now;
    return now - this.heard > SILENCE_MS;
  }

  /** Ends the Run for both. */
  quit(): void {
    if (this.over) return;
    this.over = true;
    this.say('over');
  }

  /** This player cannot or does not want to go on right now, so nobody does. */
  abstract interrupt(): void;
  abstract setReady(ready: boolean): void;
  /** Takes one of this player's own Upgrades. */
  abstract choose(index: number): boolean;
  /** Reads a reliable message. */
  abstract read(m: Record<string, unknown>): void;
  /** Reads an unreliable one. */
  abstract update(data: ArrayBuffer, now: number): void;

  protected say(t: string, more: Record<string, unknown> = {}): void {
    this.wire.send({ t, run: this.plan.id, ...more });
  }

  protected transmit(data: Uint8Array<ArrayBuffer>, now: number, surely = false): void {
    this.sentAt = now;
    this.traffic.sent++;
    this.traffic.largest = Math.max(this.traffic.largest, data.byteLength);
    this.wire.sendUpdate(data, surely);
  }

  /** Only something newer than all before it may change anything. */
  protected isNews(m: { run: number; seq: number } | null): boolean {
    const fresh = !!m && m.run === this.plan.id && m.seq > this.lastSeq;
    if (fresh) this.lastSeq = m.seq;
    this.traffic[fresh ? 'received' : 'ignored']++;
    return fresh;
  }
}

/** The side that plays the Run for both. */
export class HostRun extends Shared {
  readonly seat = HOST;
  private readonly news: { n: number; event: RunEvent }[] = [];
  private lastNews = 0;
  private sparks: RunEvent[] = [];
  private guest = { moveX: 0, moveZ: 0, jumps: 0, dodges: 0 };
  private seen = { jumps: 0, dodges: 0 };
  /** The Chest the Guest wants, at the price the Guest saw. */
  private order: { chest: number; price: number } | null = null;
  private lastShown = '';

  /** Tells the Guest to start, or to go on after a new connection. */
  announce(): void {
    const { id: run, ...plan } = this.plan;
    this.wire.send({ t: 'run', run, ...plan });
    this.hold();
    this.lastShown = '';
  }

  override detach(): void {
    super.detach();
    this.nextStretch();
  }

  interrupt(): void {
    this.stop(HOST);
  }

  setReady(ready: boolean): void {
    this.answer(HOST, ready);
  }

  choose(index: number): boolean {
    return this.take(HOST, index);
  }

  continueEndless(): void {
    if (!this.run.canContinue) return;
    this.run.continueEndless();
    this.nextStretch();
  }

  read(m: Record<string, unknown>): void {
    if (m.run !== this.plan.id) return;
    if (m.t === 'over') this.over = true;
    else if (m.t === 'pause') this.stop(GUEST);
    else if (m.t === 'ready' && m.stretch === this.stretch) this.answer(GUEST, m.ready === true);
    else if (m.t === 'pick' && m.level === this.run.level && isCount(m.index)) this.take(GUEST, m.index);
    else if (m.t === 'buy' && m.stretch === this.stretch && this.playing && isCount(m.chest) && isCount(m.price)) this.order = { chest: m.chest, price: m.price };
  }

  update(data: ArrayBuffer, now: number): void {
    const m = readInput(data);
    if (!this.isNews(m)) return;
    const { news, stretch, moveX, moveZ, jumps, dodges } = m!;
    while (this.news.length && this.news[0].n <= news) this.news.shift();
    if (!this.playing || stretch !== this.stretch) return;
    this.heard = now;
    const { guest, seen } = this;
    guest.moveX = moveX;
    guest.moveZ = moveZ;
    guest.jumps += (jumps - seen.jumps) & 255;
    guest.dodges += (dodges - seen.dodges) & 255;
    this.seen = { jumps, dodges };
  }

  /** Fills in what the Guest wants from the next step. */
  prepare(input: PlayInput, now: number): void {
    const { guest, order, run } = this;
    const pushing = now - this.heard < STALE_MS;
    input.moveX = pushing ? guest.moveX : 0;
    input.moveZ = pushing ? guest.moveZ : 0;
    input.jump = guest.jumps > 0;
    input.dodge = guest.dodges > 0;
    guest.jumps -= +input.jump;
    guest.dodges -= +input.dodge;
    // The Guest agreed to one price for one Chest. Anything else needs a new decision.
    const offer = order && run.discoveries.offer(run.players[GUEST]);
    input.buy = !!offer && offer.chest.id === order.chest && offer.price === order.price;
    this.order = null;
  }

  /** Call after the steps of a frame, before the events are cleared. */
  collect(events: readonly RunEvent[]): void {
    for (const event of events) {
      if (NEWS.has(event.type)) this.news.push({ n: ++this.lastNews, event });
      else if (this.sparks.length < MOST_SPARKS) this.sparks.push(event);
    }
  }

  /** Sends a snapshot when one is due. Call once per frame, also while paused. */
  tick(now: number): void {
    const { run } = this;
    const shown = `${run.phase} ${run.level} ${run.offers.map((o) => o.picked).join()}`;
    // Another screen, such as the result, has to come through before anything that is said about it.
    const surely = shown !== this.lastShown;
    if (!surely && (now - this.sentAt < (this.playing ? SNAPSHOT_MS : IDLE_MS) || this.wire.backlog > MAX_BACKLOG)) return;
    this.lastShown = shown;
    this.transmit(writeSnapshot(run, { run: this.plan.id, seq: ++this.seq, news: this.news.slice(0, MOST_NEWS), sparks: this.sparks }), now, surely);
    this.sparks = [];
  }

  private stop(who: number): void {
    if (!this.paused) this.ready = [false, false];
    this.paused = true;
    this.ready[who] = false;
    this.forget();
    this.hold();
  }

  private answer(who: number, ready: boolean): void {
    if (!this.paused || !this.wire.open) return;
    this.ready[who] = ready;
    if (this.ready.every(Boolean)) {
      this.paused = false;
      this.nextStretch();
    } else this.hold();
  }

  private take(player: number, index: number): boolean {
    if (!this.run.choose(player, index)) return false;
    if (this.run.phase === 'active') this.nextStretch();
    return true;
  }

  private nextStretch(): void {
    this.stretch++;
    this.ready = [false, false];
    this.forget();
    this.hold();
  }

  private forget(): void {
    this.guest = { moveX: 0, moveZ: 0, jumps: 0, dodges: 0 };
    this.seen = { jumps: 0, dodges: 0 };
    this.order = null;
    this.heard = 0;
  }

  /** Says whether play is on, and who is ready to go on. */
  private hold(): void {
    this.say('hold', { stretch: this.stretch, paused: this.paused, ready: this.ready });
  }
}

/** The side that watches the Host's Run and sends what its own player wants. */
export class GuestRun extends Shared {
  readonly seat = GUEST;
  private arrived = 0;
  /** Usual time between two snapshots. */
  private gap = 33;
  private lastNews = 0;
  private presses = { jumps: 0, dodges: 0 };
  /** An Upgrade the Host has not confirmed yet. */
  private picked: { level: number; index: number } | null = null;

  override detach(): void {
    super.detach();
    // If the Host never heard of it, the choice is open again.
    this.picked = null;
  }

  interrupt(): void {
    this.paused = true;
    this.ready = [this.ready[HOST], false];
    this.say('pause');
  }

  setReady(ready: boolean): void {
    if (this.paused) this.say('ready', { stretch: this.stretch, ready });
  }

  choose(index: number): boolean {
    const { phase, offers, level } = this.run;
    const offer = offers[GUEST];
    if (phase !== 'levelup' || !offer || offer.picked >= 0 || !offer.options[index]) return false;
    this.picked = { level, index };
    offer.picked = index;
    this.say('pick', this.picked);
    return true;
  }

  /** Orders a Chest at the price this player was looking at. */
  buy({ chest, price }: { chest: { id: number }; price: number }): void {
    if (this.playing) this.say('buy', { stretch: this.stretch, chest: chest.id, price });
  }

  read(m: Record<string, unknown>): void {
    if (m.run !== this.plan.id) return;
    if (m.t === 'over') this.over = true;
    if (m.t !== 'hold' || !isCount(m.stretch) || m.stretch < this.stretch || !Array.isArray(m.ready)) return;
    if (m.stretch > this.stretch || !m.paused !== !this.paused) {
      this.presses = { jumps: 0, dodges: 0 };
      this.heard = 0;
    }
    this.stretch = m.stretch;
    this.paused = m.paused === true;
    this.ready = [m.ready[HOST] === true, m.ready[GUEST] === true];
  }

  update(data: ArrayBuffer, now: number): void {
    const s = readSnapshot(data);
    if (!this.isNews(s)) return;
    const { run, picked } = this;
    this.gap += (Math.min(150, now - this.arrived) - this.gap) * 0.1;
    this.heard = now;
    const alpha = this.alpha(now);
    this.arrived = now;
    applySnapshot(run, s!, alpha);
    const offer = run.offers[GUEST];
    if (picked && offer && run.level === picked.level && offer.picked < 0) offer.picked = picked.index;
    for (const { n, event } of s!.news) {
      if (n <= this.lastNews) continue;
      this.lastNews = n;
      run.events.push(event);
    }
    run.events.push(...s!.sparks);
  }

  /** How far to draw between the last two snapshots. */
  alpha(now: number): number {
    return Math.min(1, (now - this.arrived) / this.gap);
  }

  /** Sends the player's intent. Call once per frame; without an input the player wants nothing. */
  tick(now: number, input?: PlayInput): void {
    const { presses } = this;
    const pressed = this.playing && !!input && (input.jump || input.dodge);
    if (pressed) {
      presses.jumps = (presses.jumps + +input.jump) & 255;
      presses.dodges = (presses.dodges + +input.dodge) & 255;
    }
    if (!pressed && now - this.sentAt < (this.playing ? INPUT_MS : IDLE_MS)) return;
    const message: InputMessage = { run: this.plan.id, seq: ++this.seq, stretch: this.stretch, news: this.lastNews, moveX: input?.moveX ?? 0, moveZ: input?.moveZ ?? 0, ...presses };
    this.transmit(writeInput(message), now);
  }
}

export type SharedRun = HostRun | GuestRun;
