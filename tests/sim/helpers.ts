import { expect } from 'vitest';
import { Run } from '../../src/sim/run.ts';
import { IDLE, type CharacterId, type PlayerInput, type UpgradeId } from '../../src/sim/types.ts';

export const act = (input: Partial<PlayerInput> = {}): PlayerInput => ({ ...IDLE, ...input });

export const newRun = (seed = 1, ...characters: CharacterId[]) =>
  new Run({ seed, players: (characters.length ? characters : (['taiga'] as const)).map((character) => ({ character })) });

/** Takes the first offered Upgrade for everyone, like a hasty player. */
export function pickAny(run: Run): void {
  while (run.phase === 'levelup') run.players.forEach((_, i) => run.choose(i, 0));
}

/** Plays on, answering any Level-up on the way. */
export function advance(run: Run, seconds: number, ...inputs: Partial<PlayerInput>[]): void {
  const all = run.players.map((_, i) => act(inputs[i]));
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    pickAny(run);
    run.step(all);
  }
}

/** Reaches the next Level-up by picking up Experience next to a player. */
export function reachLevelUp(run: Run, player = 0): void {
  const p = run.players[player];
  run.dropExperience(p.x, p.z, run.experienceNeeded - run.progress);
  for (let i = 0; i < 120 && run.phase === 'active'; i++) run.step([]);
}

export const idsFor = (run: Run, player: number) => run.offers[player].options.map((o) => o.id);

/** Levels up until each player has taken what they want, choosing only from real offers. */
export function build(run: Run, ...wishes: UpgradeId[][]): void {
  const left = wishes.map((w) => [...w]);
  for (let n = 0; n < 200 && left.some((w) => w.length); n++) {
    reachLevelUp(run);
    left.forEach((wish, i) => {
      const { options } = run.offers[i];
      const at = options.findIndex(({ id }) => wish.includes(id));
      if (at >= 0) wish.splice(wish.indexOf(options[at].id), 1);
      // Otherwise takes something no wish mentions, and preferably no new slot.
      const others = options.filter(({ id }) => !wishes.flat().includes(id)).sort((a, b) => b.level - a.level);
      run.choose(i, at >= 0 ? at : Math.max(0, options.indexOf(others[0])));
    });
    run.enemies.length = 0;
  }
  expect(left.flat()).toEqual([]);
  run.shots.length = 0;
  run.events.length = 0;
}
