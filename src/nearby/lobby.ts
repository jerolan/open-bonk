import type { Loadout } from '../save.ts';
import { CHARACTERS, MODIFIERS, WEAPONS } from '../sim/content.ts';
import type { CharacterId, ModifierId, WeaponId } from '../sim/types.ts';
import { HATS, type HatId } from '../unlocks.ts';

type Message = { t: string } & Record<string, unknown>;

export interface Seat {
  loadout: Loadout;
  ready: boolean;
}

const known = <T extends string>(all: Record<T, unknown>, v: unknown): v is T => typeof v === 'string' && Object.hasOwn(all, v);

/** What another device says about its Loadout, or null if this release knows no such thing. */
export function parseLoadout({ cat, item, hat }: Record<string, unknown>): Loadout | null {
  if (!known<CharacterId>(CHARACTERS, cat)) return null;
  if (item !== null && !known<WeaponId>(WEAPONS, item)) return null;
  if (hat !== null && !known<HatId>(HATS, hat)) return null;
  return { cat, item, hat };
}

/**
 * What the two players agreed on before a Run. Each side owns its own seat and the Host
 * owns the Challenges; changing either takes the affected readiness back.
 */
export class Lobby {
  mine: Seat;
  theirs: Seat | null = null;
  /** Counts the Host's Challenge choices, so nobody is ready for something they have not seen. */
  private rev = 0;

  constructor(
    readonly isHost: boolean,
    loadout: Loadout,
    public modifiers: ModifierId[],
    private readonly send: (message: Message) => void,
  ) {
    this.mine = { loadout: { ...loadout }, ready: false };
    // The Guest learns the Host's choice before anything can be ready.
    if (!isHost) this.modifiers = [];
  }

  /** Tells the other side everything it needs, for when the connection opens. */
  announce(): void {
    if (this.isHost) this.send({ t: 'challenges', modifiers: this.modifiers, rev: this.rev });
    this.send({ t: 'seat', ...this.mine.loadout, ready: this.mine.ready, rev: this.rev });
  }

  choose(loadout: Loadout): void {
    this.mine = { loadout: { ...loadout }, ready: false };
    this.announce();
  }

  setReady(ready: boolean): void {
    this.mine.ready = ready;
    this.announce();
  }

  challenge(modifiers: ModifierId[]): void {
    if (!this.isHost) return;
    this.modifiers = [...modifiers];
    this.rev++;
    this.unready();
    this.announce();
  }

  /** Everybody has to say yes again. */
  unready(): void {
    this.mine.ready = false;
    if (this.theirs) this.theirs.ready = false;
  }

  get bothReady(): boolean {
    return this.mine.ready && !!this.theirs?.ready;
  }

  /** Takes a message from the other side. Returns false for one that is not about the Lobby or makes no sense. */
  read(m: Record<string, unknown>): boolean {
    if (!Number.isSafeInteger(m.rev)) return false;
    if (m.t === 'seat') {
      const loadout = parseLoadout(m);
      if (!loadout) return false;
      this.theirs = { loadout, ready: m.ready === true && m.rev === this.rev };
      return true;
    }
    if (m.t !== 'challenges' || this.isHost || !Array.isArray(m.modifiers)) return false;
    if (!m.modifiers.every((id) => known<ModifierId>(MODIFIERS, id))) return false;
    this.modifiers = [...new Set(m.modifiers as ModifierId[])];
    if (m.rev !== this.rev) {
      this.rev = m.rev as number;
      this.unready();
      this.announce();
    }
    return true;
  }
}
