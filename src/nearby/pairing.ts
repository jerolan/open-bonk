/**
 * Pairing codes: everything one browser needs to reach another one directly, small
 * enough for a QR code. No DOM, no network, no timers. Codes hold local addresses and
 * secrets, so nothing here may be logged or saved.
 *
 * A code is "OB2" + base64url(role, build, nonce, ufrag, pwd, fingerprint, candidates, CRC16).
 */
export type PairingRole = 'invite' | 'reply';

export type PairingProblem = 'not_a_code' | 'damaged' | 'other_build' | 'no_address' | 'need_invite' | 'need_reply' | 'stale_reply' | 'rejected';

export class PairingError extends Error {
  constructor(readonly problem: PairingProblem) {
    super(problem);
  }
}

export interface PairingCode {
  role: PairingRole;
  /** Ties a reply to the one invite it answers. */
  nonce: number[];
  /** The session description for the browser, using the media id of its own offer. */
  toSdp(mid?: string): string;
}

const FORMAT = 'OB2';
const ROLES: PairingRole[] = ['invite', 'reply'];
/**
 * The Host always opens the encrypted channel. Were it the Guest, everybody else who
 * scanned the same invite would call the Host too and break the handshake of the one it chose.
 */
const SETUP: Record<PairingRole, string> = { invite: 'active', reply: 'passive' };
export const NONCE_BYTES = 4;
const MAX_CANDIDATES = 8;
const MAX_CHARS = 2000;
const MASKED = /^([0-9a-f]{8})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{4})-([0-9a-f]{12})\.local$/i;

const fail = (problem: PairingProblem): never => {
  throw new PairingError(problem);
};

const toBase64 = (bytes: number[]) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

function fromBase64(text: string): number[] {
  try {
    return Array.from(atob(text.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
  } catch {
    return fail('damaged');
  }
}

function crc16(bytes: number[]): number {
  let crc = 0xffff;
  for (const b of bytes) {
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = (crc & 0x8000 ? (crc << 1) ^ 0x1021 : crc << 1) & 0xffff;
  }
  return crc;
}

const word = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];

/** Both phones must run the same release, so each code carries a short mark of its own. */
function buildMark(build: string): number[] {
  let hash = 0x811c9dc5;
  for (const c of new TextEncoder().encode(build)) hash = Math.imul(hash ^ c, 0x01000193);
  return word(hash >>> 0);
}

const fromHex = (hex: string) => (hex.match(/../g) ?? []).map((h) => parseInt(h, 16));
const toHex = (bytes: number[]) => bytes.map((b) => b.toString(16).padStart(2, '0')).join('');

function packV6(address: string): number[] | null {
  const halves = address.split('::');
  if (!/^[0-9a-f:]+$/i.test(address) || halves.length > 2) return null;
  const [head, tail] = halves.map((h) => (h ? h.split(':') : []));
  const gap = 8 - head.length - (tail?.length ?? 0);
  if (tail ? gap < 1 : gap !== 0) return null;
  const groups = [...head, ...Array<string>(gap).fill('0'), ...(tail ?? [])];
  return groups.every((g) => /^[0-9a-f]{1,4}$/i.test(g)) ? groups.flatMap((g) => fromHex(g.padStart(4, '0'))) : null;
}

/** Kind 0 is a name masked by the browser, 1 an IPv4 and 2 an IPv6 address. */
function packAddress(address: string): number[] | null {
  const masked = MASKED.exec(address);
  if (masked) return [0, ...fromHex(masked.slice(1).join(''))];
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(address)) {
    const bytes = address.split('.').map(Number);
    return bytes.every((b) => b < 256) ? [1, ...bytes] : null;
  }
  const v6 = packV6(address);
  return v6 && [2, ...v6];
}

function unpackAddress(kind: number, bytes: number[]): string {
  if (kind === 1) return bytes.join('.');
  const h = toHex(bytes);
  if (kind === 0) return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}.local`;
  return h.match(/.{4}/g)!.join(':');
}

export const sdpLine = (sdp: string, name: string) => new RegExp(`^a=${name}:(.*)$`, 'm').exec(sdp.replace(/\r/g, ''))?.[1].trim();

export function encodePairing({ role, nonce, sdp, build }: { role: PairingRole; nonce: number[]; sdp: string; build: string }): string {
  const [algorithm, digest] = (sdpLine(sdp, 'fingerprint') ?? '').split(' ');
  const ufrag = sdpLine(sdp, 'ice-ufrag');
  const pwd = sdpLine(sdp, 'ice-pwd');
  if (algorithm.toLowerCase() !== 'sha-256' || !ufrag || !pwd || (role === 'reply' && sdpLine(sdp, 'setup') !== SETUP.reply)) return fail('rejected');
  const found = [...sdp.matchAll(/^a=candidate:\S+ 1 udp (\d+) (\S+) (\d+) typ host/gim)]
    .map(([, priority, address, port]) => ({ priority: Number(priority), address: packAddress(address), port: Number(port) }))
    .filter((c) => c.address)
    .sort((a, b) => b.priority - a.priority)
    .slice(0, MAX_CANDIDATES);
  if (!found.length) return fail('no_address');
  const text = (s: string) => [s.length, ...new TextEncoder().encode(s)];
  const bytes = [
    ROLES.indexOf(role),
    ...buildMark(build),
    ...nonce,
    ...text(ufrag),
    ...text(pwd),
    ...fromHex(digest.replace(/:/g, '')),
    found.length,
    ...found.flatMap((c) => [...c.address!, c.port >> 8, c.port & 255, ...word(c.priority)]),
  ];
  const crc = crc16(bytes);
  return FORMAT + toBase64([...bytes, crc >> 8, crc & 255]);
}

/** The input is untrusted: it came from a camera, a link or a clipboard. */
export function decodePairing(input: string, build: string): PairingCode {
  if (input.length > MAX_CHARS) fail('not_a_code');
  const [, format, body] = /(?:^|#c=)(OB\d)([A-Za-z0-9_-]+)$/.exec(input.replace(/\s+/g, '')) ?? fail('not_a_code');
  if (format !== FORMAT) fail('other_build');
  const all = fromBase64(body);
  const bytes = all.slice(0, -2);
  if (all.length < 8 || crc16(bytes) !== ((all.at(-2)! << 8) | all.at(-1)!)) fail('damaged');

  let at = 0;
  const take = (n: number) => (at + n > bytes.length ? fail('damaged') : bytes.slice(at, (at += n)));
  const [which] = take(1);
  if (take(4).some((b, i) => b !== buildMark(build)[i])) fail('other_build');
  const role = ROLES[which] ?? fail('damaged');
  const nonce = take(NONCE_BYTES);
  const text = () => {
    const s = String.fromCharCode(...take(take(1)[0]));
    return /^[A-Za-z0-9+/]+$/.test(s) ? s : fail('damaged');
  };
  const ufrag = text();
  const pwd = text();
  const fingerprint = toHex(take(32)).toUpperCase().match(/../g)!.join(':');
  const [total] = take(1);
  if (!total || total > MAX_CANDIDATES) fail('damaged');
  const candidates = Array.from({ length: total }, (_, i) => {
    const [kind] = take(1);
    if (kind > 2) fail('damaged');
    const address = unpackAddress(kind, take(kind === 1 ? 4 : 16));
    const [high, low] = take(2);
    const priority = take(4).reduce((n, b) => n * 256 + b, 0);
    return `a=candidate:${i + 1} 1 udp ${priority} ${address} ${high * 256 + low} typ host`;
  });
  if (at !== bytes.length) fail('damaged');
  return {
    role,
    nonce,
    toSdp: (mid = '0') =>
      [
        'v=0', 'o=- 1 2 IN IP4 127.0.0.1', 's=-', 't=0 0', `a=group:BUNDLE ${mid}`,
        'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', 'c=IN IP4 0.0.0.0',
        ...candidates,
        `a=ice-ufrag:${ufrag}`, `a=ice-pwd:${pwd}`, `a=fingerprint:sha-256 ${fingerprint}`,
        `a=setup:${SETUP[role]}`, `a=mid:${mid}`, 'a=sctp-port:5000', 'a=max-message-size:262144', '',
      ].join('\r\n'),
  };
}

export const sameNonce = (a: number[], b: number[]) => a.length === b.length && a.every((v, i) => v === b[i]);
