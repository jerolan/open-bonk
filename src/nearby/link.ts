import { decodePairing, encodePairing, NONCE_BYTES, PairingError, sameNonce, sdpLine, type PairingCode } from './pairing.ts';

/** Why a connection is over. */
export type LinkEnd = 'unsupported' | 'no_address' | 'setup_failed' | 'no_route' | 'expired' | 'left' | 'peer_left' | 'lost' | 'refused';

/** Why this side hangs up: for good, to pair again, or because it is the wrong partner. */
export type Goodbye = 'left' | 'lost' | 'refused';

/**
 * `preparing` makes the code, `waiting` shows it, `connecting` looks for a route, `open`
 * works, `quiet` has not heard from the other side for a while and `closed` is final.
 */
export type LinkPhase = 'preparing' | 'waiting' | 'connecting' | 'open' | 'quiet' | 'closed';

export interface LinkEvents {
  /** The phase or the code changed. */
  changed(): void;
  /** A reliable, ordered message, already parsed but not yet validated. */
  message(data: Record<string, unknown>): void;
  /** An unreliable one, for data that is replaced by the next. */
  update(data: ArrayBuffer): void;
}

const GATHER_MS = 8000;
const CONNECT_MS = 30_000;
const QUIET_MS = 3000;
const LOST_MS = 30_000;
const BEAT_MS = 1000;
/** Some browsers give up within seconds on a reply nobody scanned yet. */
const MAX_REPLIES = 60;
const MAX_MESSAGE_CHARS = 4096;

/**
 * One direct connection between two browsers, without any server: no signaling, STUN
 * or TURN. It never logs or stores codes and addresses.
 */
export class PeerLink {
  phase: LinkPhase = 'preparing';
  end: LinkEnd | null = null;
  /** The pairing code to show, empty when there is none. */
  code = '';
  /** Round trips of the last heartbeats, in ms. */
  readonly trips: number[] = [];
  /** Kinds of the two addresses in use, such as "host to host, udp". Never the addresses. */
  route = '';
  /** Traffic in each of the last seconds, in kbit/s. */
  readonly rates: { sent: number; received: number }[] = [];

  private pc: RTCPeerConnection | undefined;
  private control: RTCDataChannel | undefined;
  private fast: RTCDataChannel | undefined;
  private bytes = { at: 0, sent: 0, received: 0 };
  private nonce: number[] = [];
  private replies = 0;
  private heard = 0;
  private beat = 0;
  private deadline = 0;

  /** Without an invite this side makes one; with an invite it answers it. */
  constructor(
    private readonly build: string,
    private readonly events: LinkEvents,
    private readonly invite?: PairingCode,
  ) {
    queueMicrotask(() => void this.prepare());
  }

  get isHost(): boolean {
    return !this.invite;
  }

  get alive(): boolean {
    return this.phase === 'open' || this.phase === 'quiet';
  }

  /** Bytes waiting to leave; anything above zero means the route is slower than the game. */
  get backlog(): number {
    return this.fast?.bufferedAmount ?? 0;
  }

  /** Reads the Guest's reply. Throws a PairingError, and stays as it was, if it is not the right one. */
  accept(text: string): void {
    const reply = decodePairing(text, this.build);
    if (reply.role !== 'reply') throw new PairingError('need_reply');
    if (!this.isHost || this.phase !== 'waiting' || !sameNonce(reply.nonce, this.nonce)) throw new PairingError('stale_reply');
    const pc = this.pc!;
    this.become('connecting');
    this.deadline = window.setTimeout(() => this.phase === 'connecting' && this.finish('no_route'), CONNECT_MS);
    pc.setRemoteDescription({ type: 'answer', sdp: reply.toSdp(sdpLine(pc.localDescription!.sdp, 'mid')) }).catch(() => this.finish('setup_failed'));
  }

  send(message: { t: string } & Record<string, unknown>): void {
    if (this.control?.readyState !== 'open') return;
    try {
      this.control.send(JSON.stringify(message));
    } catch {
      // The channel is closing, which is reported on its own.
    }
  }

  /** Sends data that the next replaces, or that has to arrive `surely` and in order with the messages. */
  sendUpdate(data: Uint8Array<ArrayBuffer>, surely = false): void {
    const channel = surely ? this.control : this.fast;
    if (channel?.readyState !== 'open') return;
    try {
      channel.send(data);
    } catch {
      // The next update replaces this one.
    }
  }

  /** Says goodbye and ends. */
  leave(why: Goodbye = 'left'): void {
    this.send({ t: 'bye', why });
    this.finish('left');
  }

  private async prepare(): Promise<void> {
    if (typeof RTCPeerConnection === 'undefined') return this.finish('unsupported');
    let pc: RTCPeerConnection | undefined;
    try {
      pc = this.connection();
      if (this.invite) {
        this.nonce = this.invite.nonce;
        await pc.setRemoteDescription({ type: 'offer', sdp: this.invite.toSdp() });
        await pc.setLocalDescription(await pc.createAnswer());
      } else {
        this.nonce = [...crypto.getRandomValues(new Uint8Array(NONCE_BYTES))];
        await pc.setLocalDescription(await pc.createOffer());
      }
      await gathered(pc);
      if (pc !== this.pc || this.phase === 'closed') return;
      this.code = encodePairing({ role: this.isHost ? 'invite' : 'reply', nonce: this.nonce, sdp: pc.localDescription!.sdp, build: this.build });
      // A very quick route may already be open.
      if (!this.alive) this.become('waiting');
    } catch (e) {
      if (pc === this.pc) this.finish(e instanceof PairingError && e.problem === 'no_address' ? 'no_address' : 'setup_failed');
    }
  }

  private connection(): RTCPeerConnection {
    const pc = new RTCPeerConnection({ iceServers: [] });
    this.pc = pc;
    // Both sides know the channels beforehand, so neither has to announce them.
    this.control = pc.createDataChannel('control', { negotiated: true, id: 0 });
    this.fast = pc.createDataChannel('state', { negotiated: true, id: 1, ordered: false, maxRetransmits: 0 });
    for (const channel of [this.control, this.fast]) {
      channel.binaryType = 'arraybuffer';
      channel.onopen = () => pc === this.pc && this.opened();
      channel.onclose = () => pc === this.pc && this.finish('lost');
      channel.onmessage = ({ data }) => pc === this.pc && this.receive(data);
    }
    pc.onconnectionstatechange = () => {
      if (pc !== this.pc || pc.connectionState !== 'failed') return;
      if (this.alive) this.finish('lost');
      else if (this.isHost) this.finish('no_route');
      // The Host has not called yet, so this only means the browser stopped waiting: a new reply is due.
      else if (++this.replies < MAX_REPLIES) {
        this.drop();
        void this.prepare();
      } else this.finish('expired');
    };
    return pc;
  }

  private opened(): void {
    if (this.alive || this.phase === 'closed' || this.control?.readyState !== 'open' || this.fast?.readyState !== 'open') return;
    clearTimeout(this.deadline);
    this.code = '';
    this.heard = performance.now();
    this.beat = window.setInterval(() => this.check(), BEAT_MS);
    this.become('open');
    this.check();
  }

  private receive(data: unknown): void {
    this.heard = performance.now();
    if (this.phase === 'quiet') this.become('open');
    if (data instanceof ArrayBuffer) return this.events.update(data);
    if (typeof data !== 'string' || data.length > MAX_MESSAGE_CHARS) return;
    let m: Record<string, unknown>;
    try {
      m = JSON.parse(data) as Record<string, unknown>;
    } catch {
      return;
    }
    if (typeof m !== 'object' || m === null) return;
    if (m.t === 'ping') this.send({ t: 'pong', at: m.at });
    else if (m.t === 'pong') {
      const trip = this.heard - Number(m.at);
      if (trip >= 0) this.trips.push(trip);
      if (this.trips.length > 60) this.trips.shift();
    } else if (m.t === 'bye') this.finish(m.why === 'lost' || m.why === 'refused' ? m.why : 'peer_left');
    else this.events.message(m);
  }

  private check(): void {
    this.send({ t: 'ping', at: performance.now() });
    const silence = performance.now() - this.heard;
    if (silence > LOST_MS) return this.finish('lost');
    if (silence > QUIET_MS && this.phase === 'open') this.become('quiet');
    void this.measure();
  }

  private async measure(): Promise<void> {
    const stats = await this.pc?.getStats().catch(() => undefined);
    if (!stats) return;
    type Report = { type: string } & Record<string, unknown>;
    const all: Report[] = [];
    stats.forEach((r: Report) => all.push(r));
    const chosen = all.find((r) => r.type === 'transport')?.selectedCandidatePairId;
    const pair = all.find((r) => (chosen ? r.id === chosen : r.type === 'candidate-pair' && (r.selected || (r.nominated && r.state === 'succeeded'))));
    if (!pair) return;
    const kind = (id: unknown) => all.find((r) => r.id === id);
    const [mine, theirs] = [kind(pair.localCandidateId), kind(pair.remoteCandidateId)];
    if (mine && theirs) this.route = `${mine.candidateType} to ${theirs.candidateType}, ${mine.protocol}`;
    const { bytes } = this;
    this.bytes = { at: performance.now(), sent: Number(pair.bytesSent) || 0, received: Number(pair.bytesReceived) || 0 };
    // Bytes per millisecond, times 8, are kbit/s.
    const rate = (now: number, before: number) => Math.max(0, Math.round(((now - before) * 8) / (this.bytes.at - bytes.at)));
    if (bytes.at) this.rates.push({ sent: rate(this.bytes.sent, bytes.sent), received: rate(this.bytes.received, bytes.received) });
    if (this.rates.length > 60) this.rates.shift();
  }

  private become(phase: LinkPhase): void {
    this.phase = phase;
    this.events.changed();
  }

  /** Lets go of the browser's connection without its last events reaching us. */
  private drop(): void {
    const { pc } = this;
    this.pc = undefined;
    // What was just sent, such as a goodbye, gets a moment to leave.
    if (pc) setTimeout(() => pc.close(), this.alive ? 150 : 0);
  }

  private finish(end: LinkEnd): void {
    if (this.phase === 'closed') return;
    clearTimeout(this.deadline);
    clearInterval(this.beat);
    this.drop();
    this.code = '';
    this.end = end;
    this.become('closed');
  }
}

/** Resolves with whatever addresses were found in time. */
function gathered(pc: RTCPeerConnection): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(done, GATHER_MS);
    if (pc.iceGatheringState === 'complete') done();
    else pc.addEventListener('icegatheringstatechange', () => pc.iceGatheringState === 'complete' && done());
  });
}
