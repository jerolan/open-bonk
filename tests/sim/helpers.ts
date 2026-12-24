import { Run } from '../../src/sim/run.ts';
import { IDLE, type CharacterId, type PlayerInput } from '../../src/sim/types.ts';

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
