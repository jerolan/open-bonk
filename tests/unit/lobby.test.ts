import { expect, test } from 'vitest';
import { Lobby } from '../../src/nearby/lobby.ts';
import type { Loadout } from '../../src/save.ts';

const TAIGA: Loadout = { cat: 'taiga', item: null, hat: null };
const KOBE: Loadout = { cat: 'kobe', item: 'amulet', hat: 'crown' };

/** Two Lobbies whose messages arrive when `deliver` says so. */
function pair() {
  const toGuest: Record<string, unknown>[] = [];
  const toHost: Record<string, unknown>[] = [];
  const host = new Lobby(true, TAIGA, ['espresso'], (m) => toGuest.push(m));
  const guest = new Lobby(false, KOBE, ['crowded'], (m) => toHost.push(m));
  const deliver = () => {
    while (toGuest.length || toHost.length) {
      for (const m of toGuest.splice(0)) guest.read(m);
      for (const m of toHost.splice(0)) host.read(m);
    }
  };
  host.announce();
  guest.announce();
  return { host, guest, deliver };
}

test('each player brings their own Loadout and the Host decides the Challenges', () => {
  const { host, guest, deliver } = pair();
  deliver();
  expect([host.theirs?.loadout, guest.theirs?.loadout]).toEqual([KOBE, TAIGA]);
  expect(guest.modifiers).toEqual(['espresso']);
  guest.challenge(['legday']);
  deliver();
  expect(host.modifiers).toEqual(['espresso']);
});

test('changing a cat takes back only that player, new Challenges take back both', () => {
  const { host, guest, deliver } = pair();
  host.setReady(true);
  guest.setReady(true);
  deliver();
  // The Guest was ready before it knew the Challenges; nothing had changed since the first ones.
  expect([host.bothReady, guest.bothReady]).toEqual([true, true]);
  guest.choose({ ...KOBE, hat: null });
  deliver();
  expect([host.mine.ready, host.theirs?.ready]).toEqual([true, false]);
  guest.setReady(true);
  host.challenge([]);
  deliver();
  expect([host.mine.ready, host.theirs?.ready, guest.mine.ready, guest.theirs?.ready]).toEqual([false, false, false, false]);
});

test('messages this release does not understand change nothing', () => {
  const { host, guest, deliver } = pair();
  deliver();
  const seat = { t: 'seat', cat: 'taiga', item: null, hat: null, ready: true, rev: 0 };
  for (const bad of [{ ...seat, cat: 'constructor' }, { ...seat, item: 'nuke' }, { ...seat, hat: 4 }, { ...seat, rev: 'x' }, { t: 'challenges', modifiers: [], rev: 9 }, { t: 'other', rev: 0 }]) {
    expect(host.read(bad)).toBe(false);
  }
  expect(host.theirs).toEqual({ loadout: KOBE, ready: false });
  expect(guest.read({ t: 'challenges', modifiers: ['nope'], rev: 3 })).toBe(false);
  expect(guest.modifiers).toEqual(['espresso']);
});
