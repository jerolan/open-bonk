import { expect, test } from 'vitest';
import { decodePairing, encodePairing, PairingError, type PairingProblem, type PairingRole } from '../../src/nearby/pairing.ts';

const FINGERPRINT = Array.from({ length: 32 }, (_, i) => (i * 7).toString(16).padStart(2, '0').toUpperCase()).join(':');
const sdp = (setup: string, candidates = ['a=candidate:1 1 udp 2113937151 192.168.1.20 50123 typ host']) =>
  ['v=0', 'm=application 9 UDP/DTLS/SCTP webrtc-datachannel', ...candidates, 'a=ice-ufrag:aB3+', 'a=ice-pwd:abcdefghijklmnopqrstuv12', `a=fingerprint:sha-256 ${FINGERPRINT}`, `a=setup:${setup}`, 'a=mid:0', ''].join('\r\n');
const encode = (role: PairingRole, over: Partial<Parameters<typeof encodePairing>[0]> = {}) =>
  encodePairing({ role, nonce: [1, 2, 3, 4], sdp: sdp(role === 'invite' ? 'actpass' : 'passive'), build: 'abc', ...over });

function problemOf(act: () => unknown): PairingProblem | null {
  try {
    act();
    return null;
  } catch (e) {
    return (e as PairingError).problem;
  }
}

test('a code carries everything the other browser needs, from a link or as text', () => {
  const candidates = [
    'a=candidate:1 1 udp 2113937151 0a1b2c3d-1111-4222-8333-0123456789ab.local 50123 typ host generation 0',
    'a=candidate:2 1 UDP 2113937150 fe80::1:2 50124 typ host',
    'a=candidate:3 1 udp 2113937149 10.0.0.7 65535 typ host',
  ];
  const code = encode('invite', { sdp: sdp('actpass', candidates) });
  for (const text of [code, `https://example.test/open-bonk/#c=${code}`, ` ${code.slice(0, 20)}\n${code.slice(20)} `]) {
    const read = decodePairing(text, 'abc');
    expect([read.role, read.nonce]).toEqual(['invite', [1, 2, 3, 4]]);
    const out = read.toSdp('data');
    expect(out).toContain('udp 2113937151 0a1b2c3d-1111-4222-8333-0123456789ab.local 50123 typ host');
    expect(out).toContain('fe80:0000:0000:0000:0000:0000:0001:0002 50124');
    expect(out).toContain('10.0.0.7 65535');
    for (const line of ['a=ice-ufrag:aB3+', 'a=ice-pwd:abcdefghijklmnopqrstuv12', `a=fingerprint:sha-256 ${FINGERPRINT}`, 'a=setup:active', 'a=mid:data']) expect(out).toContain(line);
  }
});

test('only the Host opens the channel, so others with the same invite cannot disturb it', () => {
  expect(decodePairing(encode('reply'), 'abc').toSdp()).toContain('a=setup:passive');
  expect(problemOf(() => encode('reply', { sdp: sdp('active') }))).toBe('rejected');
});

test('only addresses of the local network are offered', () => {
  const outside = ['a=candidate:1 1 udp 1 203.0.113.9 5000 typ srflx raddr 0.0.0.0 rport 0', 'a=candidate:2 1 tcp 1 10.0.0.7 9 typ host tcptype active'];
  expect(problemOf(() => encode('invite', { sdp: sdp('actpass', outside) }))).toBe('no_address');
});

test('foreign, damaged and incompatible codes each say what is wrong', () => {
  const code = encode('invite');
  const middle = code.length >> 1;
  const swapped = code.slice(0, middle) + (code[middle] === 'A' ? 'B' : 'A') + code.slice(middle + 1);
  const cases: [string, PairingProblem][] = [
    ['', 'not_a_code'],
    ['https://example.test/menu', 'not_a_code'],
    ['x'.repeat(5000), 'not_a_code'],
    [swapped, 'damaged'],
    [code.slice(0, -9), 'damaged'],
    ['OB2AAAA', 'damaged'],
    [`OB1${code.slice(3)}`, 'other_build'],
    [encode('invite', { build: 'abd' }), 'other_build'],
  ];
  for (const [text, problem] of cases) expect([text.slice(0, 30), problemOf(() => decodePairing(text, 'abc'))]).toEqual([text.slice(0, 30), problem]);
});
