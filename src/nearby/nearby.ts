import type { Loadout, SaveData } from '../save.ts';
import type { ModifierId } from '../sim/types.ts';
import type { MenuLayer } from '../ui/menu.ts';
import { busyScreen, endedScreen, inviteScreen, joinScreen, nearbyLobbyScreen, nearbyScreen, PROBLEMS, replyScreen, type NearbyProblem } from '../ui/nearby-screens.ts';
import type { LoadoutRow } from '../ui/screens.ts';
import { PeerLink, type Goodbye, type LinkEnd } from './link.ts';
import { Lobby } from './lobby.ts';
import { decodePairing, PairingError } from './pairing.ts';
import { GUEST, GuestRun, HOST, HostRun, parsePlan, type SharedRun, type Wire } from './shared-run.ts';
import { drawQr, QrCamera } from './qr.ts';

/** What the rest of the game lends to Nearby Co-op. */
export interface NearbyHost {
  build: string;
  menu: MenuLayer;
  overlay: HTMLElement;
  save(): SaveData;
  challenges(): ModifierId[];
  changeLoadout(row: LoadoutRow, by: number): void;
  toggleChallenge(id: ModifierId): void;
  /** Shows the cats of both seats behind the menu. */
  pose(loadouts: Loadout[]): void;
  seed(): number;
  /** Shows a shared Run that just began. */
  play(run: SharedRun): void;
  exit(): void;
}

const INVITE = '#c=';
/** Lets a Guest whose page was closed return to the Run, also in another tab of the same browser. */
const PASS_KEY = 'open-bonk/partner';

/** Proves to the Host that this is the Guest the Run began with. */
interface Pass {
  run: number;
  key: string;
}

/** Pairs two devices, and keeps their Lobby and the Run they share. */
export class Nearby {
  /** The Run in progress, until this player is back in the Lobby. */
  run: SharedRun | undefined;
  private link: PeerLink | undefined;
  /** Both sides know who they are talking to. Before that, nothing else is read. */
  private met = false;
  private greeted: PeerLink | undefined;
  /** The secret the Host gave this Guest, new for each Lobby. */
  private key = '';
  private pass: Pass | null = readPass();
  private lobby: Lobby | undefined;
  private readonly camera = new QrCamera();
  private problem: NearbyProblem | null = null;
  /** Connections that broke during a Run, and why the last one did. */
  private breaks = { count: 0, last: null as LinkEnd | null };
  private place: 'closed' | 'choice' | 'join' | 'link' = 'closed';
  private posed = '';
  /** The screen on show, to tell a refresh from a new one. */
  private shown = '';
  private awake: WakeLockSentinel | undefined;

  constructor(private readonly game: NearbyHost) {
    // A page that goes away tells the other side at once, instead of leaving it waiting.
    window.addEventListener('pagehide', () => this.link?.leave());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && this.link) void this.stayAwake();
    });
  }

  get connected(): boolean {
    return !!this.link?.alive && this.met;
  }

  /** The Run waits for a new connection between the same two players. */
  get mending(): boolean {
    return !!this.run && !this.run.over && !this.connected;
  }

  get quiet(): boolean {
    return this.link?.phase !== 'open';
  }

  open(): void {
    this.reset();
    this.place = 'choice';
    this.render();
  }

  /** Joins with an invite that was opened as a link. */
  openInvite(text: string): void {
    this.reset();
    this.place = 'join';
    this.render();
    this.use(text);
  }

  back(): void {
    this.run?.quit();
    if (this.run) this.keepPass(null);
    this.reset();
    this.game.exit();
  }

  /** Leaves the shared Run for the Lobby, or for what became of it. */
  leaveRun(): void {
    this.run?.quit();
    this.run = undefined;
    this.keepPass(null);
    this.posed = this.shown = '';
    this.render();
  }

  /** Gives up on a connection that went quiet, and pairs again. */
  repair(): void {
    this.hangUp('lost');
    this.mend();
  }

  /** Shows how to get the partner back. */
  showMending(): void {
    this.shown = '';
    this.render();
  }

  /** Takes an invite for the waiting Run that was opened as a link. */
  takeInvite(text: string): void {
    if (!this.link) this.use(text);
  }

  /** What may be shown or exported: no codes, addresses or anything else that identifies a device. */
  summary() {
    const { link, lobby, run } = this;
    return {
      role: link ? (link.isHost ? 'host' : 'guest') : null,
      phase: link?.phase ?? null,
      end: link?.end ?? null,
      route: link?.route ?? '',
      trip: spread(link?.trips),
      sent: spread(link?.rates.map((r) => r.sent)),
      received: spread(link?.rates.map((r) => r.received)),
      problem: this.problem,
      mending: this.mending,
      breaks: { ...this.breaks },
      lobby: lobby && { mine: structuredClone(lobby.mine), theirs: structuredClone(lobby.theirs), modifiers: [...lobby.modifiers], bothReady: lobby.bothReady },
      run: run ? { seat: run.seat, paused: run.paused, ready: [...run.ready], over: run.over, stretch: run.stretch, ...run.traffic } : null,
    };
  }

  private reset(): void {
    this.hangUp();
    this.lobby = this.run = undefined;
    this.problem = null;
    this.place = 'closed';
    this.posed = '';
    void this.awake?.release().catch(() => {});
    this.awake = undefined;
  }

  private hangUp(why?: Goodbye): void {
    this.camera.stop();
    const { link } = this;
    this.link = undefined;
    this.met = false;
    link?.leave(why);
  }

  /** Holds the Run and starts over with new codes: the Host shows an invite, the Guest scans it. */
  private mend(why: LinkEnd = 'lost'): void {
    this.breaks = { count: this.breaks.count + 1, last: why };
    this.link = undefined;
    this.met = false;
    this.problem = null;
    this.run!.detach();
    if (this.run!.seat === HOST) return this.connect();
    this.place = 'join';
    this.render();
  }

  private connect(invite?: ReturnType<typeof decodePairing>): void {
    this.place = 'link';
    const link: PeerLink = new PeerLink(
      this.game.build,
      {
        changed: () => link === this.link && this.changed(link),
        message: (m) => link === this.link && this.read(m),
        update: (data) => link === this.link && this.met && this.run?.update(data, performance.now()),
      },
      invite,
    );
    this.link = link;
    void this.stayAwake();
    this.render();
  }

  private changed(link: PeerLink): void {
    const { run } = this;
    if (link.alive && this.greeted !== link) {
      this.greeted = link;
      this.camera.stop();
      this.problem = null;
      if (!link.isHost) link.send({ t: 'hello' });
    }
    if (link.phase === 'closed') {
      this.camera.stop();
      const broke = this.met;
      this.met = false;
      // A Host who leaves takes the Run along. Everybody else may come back to it.
      if (broke && run && (run.finished || (link.end === 'peer_left' && run.seat === GUEST))) run.quit();
      else if (broke && run) return this.mend(link.end!);
    }
    this.render();
  }

  /**
   * The Host decides who may come in: anybody into a new Lobby, but only its own Guest into
   * a waiting Run. It asks for that Run, so the Guest shows the pass to no other Host.
   */
  private meet(m: Record<string, unknown>): void {
    const { run } = this;
    const link = this.link!;
    if (!link.isHost && m.t === 'who') return link.send({ t: 'pass', key: this.pass?.run === m.run ? this.pass?.key : '' });
    if (link.isHost && run && m.t === 'hello') return link.send({ t: 'who', run: run.plan.id });
    if (link.isHost && m.t === (run ? 'pass' : 'hello')) {
      if (run && m.key !== this.key) {
        this.hangUp('refused');
        this.problem = 'other_guest';
        return this.connect();
      }
      if (!run) this.key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
      this.met = true;
      link.send({ t: 'welcome', key: this.key, run: run?.plan.id ?? null });
      this.greet();
      if (run instanceof HostRun) run.announce();
    } else if (!link.isHost && m.t === 'welcome' && typeof m.key === 'string') {
      this.key = m.key;
      this.met = true;
      // The Host has moved on, so the Run this Guest was waiting for is over.
      if (run && m.run !== run.plan.id) run.quit();
      this.greet();
    } else return;
    this.render();
  }

  private greet(): void {
    const link = this.link!;
    if (!this.run || this.run.over) this.lobby = undefined;
    this.lobby ??= new Lobby(link.isHost, this.game.save().loadouts[0], this.game.challenges(), (m) => this.link?.send(m));
    this.lobby.unready();
    this.lobby.announce();
  }

  private read(m: Record<string, unknown>): void {
    if (!this.met) this.meet(m);
    else if (this.lobby?.read(m)) this.render();
    else if (m.t === 'run') this.follow(m);
    else this.run?.read(m);
  }

  /** The Host started. A Guest who is not ready for exactly this Run after all stays in the Lobby. */
  private follow(m: Record<string, unknown>): void {
    const { link, lobby } = this;
    const plan = parsePlan(m);
    if (!link || link.isHost || !plan || plan.id === this.run?.plan.id) return;
    if (!this.run && plan.id === this.pass?.run && this.key === this.pass.key) {
      // This page was reloaded in the middle of the Run.
      const run = new GuestRun(plan, this.wire);
      run.paused = true;
      return this.begin(run);
    }
    const { cat, item, hat } = plan.loadouts[1];
    const mine = lobby!.mine;
    const agreed = mine.ready && mine.loadout.cat === cat && mine.loadout.item === item && mine.loadout.hat === hat;
    if (agreed && !this.run) this.begin(new GuestRun(plan, this.wire));
    else link.send({ t: 'over', run: plan.id });
  }

  private start(): void {
    const { link, lobby } = this;
    if (!link?.isHost || link.phase !== 'open' || !lobby?.bothReady) return;
    const [id] = crypto.getRandomValues(new Uint32Array(1));
    const plan = { id, seed: this.game.seed(), loadouts: [lobby.mine.loadout, lobby.theirs!.loadout], modifiers: lobby.modifiers };
    const run = new HostRun(plan, this.wire);
    run.announce();
    this.begin(run);
  }

  private begin(run: SharedRun): void {
    this.run = run;
    if (run.seat === GUEST) this.keepPass({ run: run.plan.id, key: this.key });
    // The next Run takes a new agreement.
    this.lobby!.unready();
    this.game.play(run);
  }

  /** The connection as the Run sees it, whichever one that is by then. Nothing leaves before both know who is there. */
  private readonly wire: Wire = ((nearby: Nearby) => ({
    get open() {
      return nearby.met && nearby.link?.phase === 'open';
    },
    get backlog() {
      return nearby.link?.backlog ?? 0;
    },
    send: (m) => nearby.met && nearby.link?.send(m),
    sendUpdate: (data, surely) => nearby.met && nearby.link?.sendUpdate(data, surely),
  }))(this);

  /** Reads a code from the camera, a link or the clipboard. Returns whether it was the right one. */
  private use(text: string): boolean {
    try {
      if (this.link) this.link.accept(text);
      else {
        const invite = decodePairing(text, this.game.build);
        if (invite.role !== 'invite') throw new PairingError('need_invite');
        this.camera.stop();
        this.connect(invite);
      }
      this.problem = null;
      return true;
    } catch (e) {
      this.report(e instanceof PairingError ? e.problem : 'rejected');
      return false;
    }
  }

  /** Shows a problem without disturbing the camera or the field on screen. */
  private report(problem: NearbyProblem): void {
    this.problem = problem;
    const line = this.game.overlay.querySelector<HTMLElement>('.problem');
    if (!line) return;
    line.hidden = false;
    if (line.textContent !== PROBLEMS[problem]) line.textContent = PROBLEMS[problem];
  }

  private async scan(): Promise<void> {
    this.problem = null;
    if (this.camera.on) this.camera.stop();
    else {
      const problem = await this.camera.start(
        () => this.game.overlay.querySelector('video'),
        (text) => this.use(text),
      );
      // The player may have left while the browser was asking.
      if (this.place === 'closed') return;
      if (problem) this.problem = problem;
    }
    this.render('scan');
  }

  private act(action: string): void {
    const [name, value] = action.split(':');
    const { lobby } = this;
    if (name === 'back') this.back();
    else if (name === 'create') this.connect();
    else if (name === 'join') this.join();
    else if (name === 'retry') {
      const hosted = this.run ? this.run.seat === HOST : this.link?.isHost;
      if (this.run) this.hangUp();
      else this.reset();
      this.problem = null;
      if (hosted) this.connect();
      else this.join();
    } else if (name === 'start') this.start();
    else if (name === 'scan') void this.scan();
    else if (name === 'copy') void this.copy();
    else if (name === 'paste') void this.paste();
    else if (lobby) {
      if (name === 'previous' || name === 'next') {
        this.game.changeLoadout(value as LoadoutRow, name === 'next' ? 1 : -1);
        lobby.choose(this.game.save().loadouts[0]);
      } else if (name === 'challenge') {
        this.game.toggleChallenge(value as ModifierId);
        lobby.challenge(this.game.challenges());
      } else if (name === 'ready') lobby.setReady(!lobby.mine.ready);
      this.render(action);
    }
  }

  private join(): void {
    this.place = 'join';
    this.render();
    void this.scan();
  }

  /** What the other device needs. A Guest's camera app can open the invite, so that one is a link. */
  private get shared(): string {
    const { code, isHost } = this.link!;
    return isHost ? location.origin + location.pathname + INVITE + code : code;
  }

  private async copy(): Promise<void> {
    if (!this.link?.code) return;
    const text = this.shared;
    let copied = true;
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const field = document.createElement('textarea');
      field.value = text;
      this.game.overlay.append(field);
      field.select();
      copied = document.execCommand('copy');
      field.remove();
    }
    const button = this.game.overlay.querySelector<HTMLElement>('[data-action="copy"]');
    if (button) button.textContent = copied ? 'Copied' : 'Could not copy';
  }

  private async paste(): Promise<void> {
    const field = this.game.overlay.querySelector<HTMLInputElement>('.paste input');
    if (field?.value) return void this.use(field.value);
    try {
      this.use(await navigator.clipboard.readText());
    } catch {
      this.report('no_clipboard');
      field?.focus();
    }
  }

  private keepPass(pass: Pass | null): void {
    this.pass = pass;
    try {
      if (pass) localStorage.setItem(PASS_KEY, JSON.stringify(pass));
      else localStorage.removeItem(PASS_KEY);
    } catch {
      // Without storage only this page can return.
    }
  }

  private render(focus?: string): void {
    if (this.run && !this.mending) return;
    const { menu, overlay } = this.game;
    const { link, lobby, camera, problem } = this;
    const now = link?.alive ? (this.met ? 'open' : 'hello') : (link?.phase ?? this.place);
    // A refresh keeps the focus; a new screen never inherits it, or it would start on Cancel.
    if (now !== this.shown) focus = now === 'open' ? 'ready' : now === 'waiting' && link!.isHost ? 'scan' : undefined;
    else focus ??= (overlay.contains(document.activeElement) && (document.activeElement as HTMLElement).dataset.action) || undefined;
    this.shown = now;
    // The camera may answer while somebody is already typing or pasting.
    const before = overlay.querySelector<HTMLInputElement>('.paste input');
    const typed = before?.value;
    const typing = !!before && before === document.activeElement;
    menu.show(this.screen(), (action) => this.act(action), { focus });
    if (lobby && now === 'open') this.pose(lobby);
    const field = overlay.querySelector<HTMLInputElement>('.paste input');
    if (field && typed) field.value = typed;
    if (typing) field?.focus();
    // Typing belongs to the field, not to the cats or the menu.
    field?.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') e.stopPropagation();
      if (e.key === 'Enter') this.use(field.value);
    });
    field?.addEventListener('input', (e) => (e as InputEvent).inputType === 'insertFromPaste' && this.use(field.value));
    const qr = overlay.querySelector<HTMLCanvasElement>('canvas.qr');
    if (qr && link?.code) drawQr(qr, this.shared);
    if (!camera.on && !problem) return;
    overlay.querySelector('.problem')?.scrollIntoView({ block: 'nearest' });
  }

  private screen(): string {
    const { link, lobby, problem, mending } = this;
    if (this.place === 'choice') return nearbyScreen();
    if (!link) return joinScreen(this.camera.on, problem, mending);
    switch (link.phase) {
      case 'preparing':
        return busyScreen('One moment', 'Finding a way to reach this device.', mending);
      case 'waiting':
        return link.isHost ? inviteScreen(this.camera.on, problem, mending) : replyScreen(mending);
      case 'connecting':
        return busyScreen('Connecting', 'The codes match. Looking for a direct way to the other device.', mending);
      case 'closed':
        return endedScreen(link.end!, mending);
      default:
        if (!lobby || !this.met) return busyScreen('Connecting', 'Saying hello.', mending);
        return nearbyLobbyScreen(lobby, this.game.save(), link.phase === 'quiet');
    }
  }

  private pose({ mine, theirs, isHost }: Lobby): void {
    const loadouts = (isHost ? [mine, theirs] : [theirs, mine]).flatMap((seat) => (seat ? [seat.loadout] : []));
    const next = JSON.stringify(loadouts);
    if (next === this.posed) return;
    this.posed = next;
    this.game.pose(loadouts);
  }

  private async stayAwake(): Promise<void> {
    try {
      const lock = await navigator.wakeLock?.request('screen');
      if (!lock) return;
      if (this.link && (!this.awake || this.awake.released)) this.awake = lock;
      else await lock.release();
    } catch {
      // The screen may turn off; the connection then waits for it.
    }
  }
}

/** What was usual and what was worst among the last samples, or null without any. */
function spread(samples: readonly number[] = []) {
  if (!samples.length) return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (q: number) => Math.round(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] * 10) / 10;
  return { samples: sorted.length, p50: at(0.5), p95: at(0.95), max: at(1) };
}

function readPass(): Pass | null {
  try {
    const { run, key } = JSON.parse(localStorage.getItem(PASS_KEY) ?? '{}') as Partial<Pass>;
    return typeof run === 'number' && typeof key === 'string' ? { run, key } : null;
  } catch {
    return null;
  }
}

/** Takes an invite out of the address bar, so it is neither shared by accident nor used twice. */
export function takeInvite(): string | null {
  if (!location.hash.startsWith(INVITE)) return null;
  const text = location.hash;
  history.replaceState(null, '', location.pathname + location.search);
  return text;
}
