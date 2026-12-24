import { MODIFIERS, WEAPONS } from './sim/content.ts';
import type { Run } from './sim/run.ts';
import type { ModifierId, WeaponId } from './sim/types.ts';

export type HatId = 'party' | 'flower' | 'crown' | 'wizard';

export const HATS: Record<HatId, { name: string; text: string; price: number }> = {
  party: { name: 'Party Hat', text: 'Nobody told them whose birthday it is.', price: 15 },
  flower: { name: 'Daisy', text: 'Picked without permission.', price: 25 },
  wizard: { name: 'Wizard Hat', text: 'Contains no magic. Do not mention it.', price: 40 },
  crown: { name: 'Tiny Crown', text: 'Merely confirms what every cat knew.', price: 60 },
};

const ITEM_PRICE = 20;

export const itemUnlock = (id: WeaponId) => `item:${id}`;
export const hatUnlock = (id: HatId) => `hat:${id}`;

export interface Unlock {
  id: string;
  name: string;
  text: string;
  price: number;
  item?: WeaponId;
  hat?: HatId;
}

/** More ways to begin a Run, never a stronger cat: every Weapon can be found without them. */
export const UNLOCKS: Unlock[] = [
  ...(Object.keys(WEAPONS) as WeaponId[]).map((item) => ({
    id: itemUnlock(item),
    name: WEAPONS[item].name,
    text: 'Any cat can start with it.',
    price: ITEM_PRICE,
    item,
  })),
  ...(Object.keys(HATS) as HatId[]).map((hat) => ({ id: hatUnlock(hat), ...HATS[hat], hat })),
];

const SECONDS_PER_SARDINE = 30;
const SARDINES_PER_BOSS = 25;

/** Extra Sardines for the chosen Challenge Modifiers, as a fraction. */
export const bonusOf = (modifiers: readonly ModifierId[]) => modifiers.reduce((sum, id) => sum + MODIFIERS[id].bonus, 0);

export interface Reward {
  survival: number;
  bosses: number;
  /** Earned by Challenge Modifiers, on top of the rest. */
  bonus: number;
  total: number;
}

/** Sardines earned by a Run so far. */
export function rewardFor(run: Pick<Run, 'time' | 'modifiers'> & { waves: { bossesBeaten: number } }): Reward {
  const survival = Math.floor(run.time / SECONDS_PER_SARDINE);
  const bosses = run.waves.bossesBeaten * SARDINES_PER_BOSS;
  const bonus = Math.floor((survival + bosses) * bonusOf(run.modifiers) + 1e-9);
  return { survival, bosses, bonus, total: survival + bosses + bonus };
}
