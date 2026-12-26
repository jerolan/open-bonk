import { deviceName, KEYBOARD } from '../input/devices.ts';
import type { PlayerSlots } from '../input/slots.ts';
import { CHARACTERS, WEAPONS } from '../sim/content.ts';
import type { Loadout, SaveData, SaveProblem } from '../save.ts';
import { LOOT } from '../sim/loot.ts';
import type { Run } from '../sim/run.ts';
import type { CharacterId, WeaponId } from '../sim/types.ts';
import { HATS, UNLOCKS, type Reward } from '../unlocks.ts';
import { activeChallenges, saveNotice } from './home-screens.ts';
import { icon } from './icons.ts';
import { clock } from './menu.ts';

export const titleScreen = (save: SaveData, problem: SaveProblem | null) => `<main class="title">
  <h1 class="logo outlined"><span>open</span>BONK</h1>
  <p class="lede outlined">The forest is full of gym rats. Four cats have had enough. Survive 20 minutes, then unplug whatever is humming in there.</p>
  <div class="stack">
    <button class="btn primary" data-action="solo">Solo Run</button>
    <div class="trio">
      <button class="btn" data-action="coop">Local Co-op<small>Two players, one screen.</small></button>
      <button class="btn" data-action="nearby">Nearby Co-op<small>Two players, two devices.</small></button>
    </div>
    <div class="trio">
      <button class="btn" data-action="challenges">Challenges${save.modifiers.length ? `<small>${save.modifiers.length} on</small>` : '<small>Optional</small>'}</button>
      <button class="btn" data-action="unlocks">Unlocks<small>${save.sardines} Sardines</small></button>
      <button class="btn" data-action="settings">Settings<small>Camera, text</small></button>
    </div>
  </div>
  ${saveNotice(problem)}
  <p class="keys outlined thumbs">Left thumb moves, right thumb looks.<br />Attacks are automatic.</p>
  <p class="keys outlined"><kbd>WASD</kbd> move · <kbd>Mouse</kbd> or <kbd>Q</kbd> <kbd>E</kbd> camera<br /><kbd>Space</kbd> jump · <kbd>Shift</kbd> dodge · <kbd>Esc</kbd> pause<br />Controller: sticks, <kbd>A</kbd> jump, <kbd>B</kbd> dodge<br />Attacks are automatic.</p>
</main>`;

export const startingItem = ({ cat, item }: Pick<Loadout, 'cat' | 'item'>) => {
  const weapon = item ?? CHARACTERS[cat].startingItem;
  return `<span class="item">${icon(weapon)}<span><b>${WEAPONS[weapon].name}</b><small>${WEAPONS[weapon].levels[0]}</small></span></span>`;
};

export type LoadoutRow = keyof Loadout;

/** What can be changed before a Run. Rows without anything unlocked stay out of the way. */
export const loadoutRows = (unlocks: readonly string[]): LoadoutRow[] => {
  const owned = UNLOCKS.filter((u) => unlocks.includes(u.id));
  return ['cat', ...(owned.some((u) => u.item) ? ['item' as const] : []), ...(owned.some((u) => u.hat) ? ['hat' as const] : [])];
};

export const rowText = (row: LoadoutRow, { cat, item, hat }: Loadout) => {
  if (row === 'cat') return CHARACTERS[cat].name;
  if (row === 'item') return item ? WEAPONS[item as WeaponId].name : 'Own item';
  return hat ? HATS[hat].name : 'No hat';
};
export const ROW_NAMES: Record<LoadoutRow, string> = { cat: 'cat', item: 'Starting Item', hat: 'hat' };

export const characterScreen = ({ loadouts: [mine], unlocks, modifiers }: SaveData) => `<main class="title select">
  <h1 class="outlined">Pick your cat</h1>
  <div class="stack">${(Object.keys(CHARACTERS) as CharacterId[])
    .map((cat) => `<button class="btn" data-action="pick:${cat}"><b>${CHARACTERS[cat].name}</b><small>${CHARACTERS[cat].tagline}</small>${mine.item ? '' : startingItem({ cat, item: null })}</button>`)
    .join('')}
    <div class="trio">${loadoutRows(unlocks)
      .filter((row) => row !== 'cat')
      .map((row) => `<button class="btn" data-action="next:0:${row}"><small>${row === 'item' ? 'Starts with' : 'Wears'}</small>${rowText(row, mine)}${row === 'item' && mine.item ? `<small>${WEAPONS[mine.item].levels[0]}</small>` : ''}</button>`)
      .join('')}</div>
    <button class="btn" data-action="back">Back</button>
  </div>
  ${activeChallenges(modifiers)}
  <p class="keys outlined">Every cat can find every Weapon later.<br /><kbd>Backspace</kbd> or <kbd>B</kbd> to go back</p>
</main>`;

/** `rows` says which row each player's own device is changing. */
export const lobbyScreen = (slots: PlayerSlots, { loadouts, unlocks, modifiers }: SaveData, rows: LoadoutRow[]) => `<div class="center panel wide low" role="dialog" aria-label="Local Co-op">
  <h1>Who is playing?</h1>
  <div class="seats">${slots.owners
    .map((owner, i) => {
      const mine = loadouts[i];
      const picker = (row: LoadoutRow, _: number, all: LoadoutRow[]) =>
        `<div class="picker ${row}${all.length > 1 && rows[i] === row ? ' current' : ''}"><button class="btn" data-action="previous:${i}:${row}" aria-label="Previous ${ROW_NAMES[row]}">◂</button><strong>${rowText(row, mine)}</strong><button class="btn" data-action="next:${i}:${row}" aria-label="Next ${ROW_NAMES[row]}">▸</button></div>`;
      return `<section class="seat p${i + 1}" aria-label="Player ${i + 1}"><b>Player ${i + 1}</b>
      ${
        owner
          ? `${loadoutRows(unlocks).map(picker).join('')}
             <small>${CHARACTERS[mine.cat].tagline}</small>${startingItem(mine)}
             <small>${deviceName(owner)} · <kbd>${owner === KEYBOARD ? 'Backspace' : 'B'}</kbd> to leave</small>`
          : `<span>Press <kbd>A</kbd> or <kbd>Enter</kbd></span><small>on the device you want to use</small>`
      }
    </section>`;
    })
    .join('')}</div>
  ${activeChallenges(modifiers)}
  <div class="stack">
    <button class="btn primary" data-action="start" ${slots.full ? '' : 'disabled'}>${slots.full ? 'Start Run' : 'Waiting for players'}</button>
    <button class="btn" data-action="quit">Back to title<small>Esc, or B before joining</small></button>
  </div>
</div>`;

export const lootList = (run: Run) =>
  run.players
    .map((p, i) => {
      const items = LOOT.filter((item) => p.loot[item.id]);
      if (!items.length) return '';
      return `<section><h2>P${i + 1} · ${CHARACTERS[p.character].name}</h2>
      <ul aria-label="Player ${i + 1} loot">${items.map((item) => `<li><b>${item.name} ×${p.loot[item.id]}</b> ${item.effect(run.balance.loot)}</li>`).join('')}</ul></section>`;
    })
    .join('');

export function pauseScreen(slots: PlayerSlots, run: Run): string {
  const missing = slots.owners.indexOf(null) + 1;
  const notice = missing
    ? `<p class="notice" role="alert"><b>Player ${missing} lost their controller.</b> ${
        slots.owners.length > 1 ? 'Reconnect it and press <kbd>A</kbd>, or press <kbd>Enter</kbd> to use the keyboard.' : 'Reconnect it, or go on with what you have at hand.'
      }</p>`
    : '';
  const loot = lootList(run);
  return `<div class="scrim"></div><div class="center panel paused" role="dialog" aria-label="Paused"><h1>Paused</h1>${notice}${activeChallenges(run.modifiers)}
    <div class="stack">
      <button class="btn primary" data-action="resume">${missing ? 'Continue anyway' : 'Resume'}</button>
      <button class="btn" data-action="settings">Settings</button>
      <button class="btn" data-action="restart">Restart Run</button>
      <button class="btn" data-action="quit">Quit to title</button>
    </div>${loot ? `<div class="loot-list" tabindex="0" role="region" aria-label="Loot Items">${loot}</div>` : ''}</div>`;
}

const tally = (run: Run) => `<dl class="tally"><dt>Survived</dt><dd>${clock(run.time)}</dd><dt>Bonked</dt><dd>${run.kills}</dd><dt>Level</dt><dd>${run.level}</dd>${
  run.waves.bossesBeaten ? `<dt>Vacuums unplugged</dt><dd>${run.waves.bossesBeaten}</dd>` : ''
}</dl>`;

/** What a Run paid, and what it can buy. */
export interface Payment {
  reward: Reward;
  sardines: number;
  affordable: boolean;
}

const payment = ({ reward, sardines, affordable }: Payment) => `<div class="payment">${icon('sardine')}<p><b>+${reward.total} Sardines</b>${
  reward.bonus ? ` <span>(${reward.bonus} from Challenges)</span>` : ''
}<br />You have ${sardines}.${affordable ? ' There is something new for you in Unlocks.' : ''}</p></div>`;

const victoryChoices = (run: Run) => `<div class="stack">
    ${run.canContinue ? '<button class="btn primary" data-action="endless">Endless Mode<small>Keep your Build. The forest only gets angrier.</small></button>' : ''}
    <button class="btn ${run.canContinue ? '' : 'primary'}" data-action="restart">New Run</button>
    <button class="btn" data-action="quit">Back to title</button>
  </div>`;

export const victoryScreen = (run: Run, paid: Payment, choices = victoryChoices(run)) => `<div class="scrim light"></div>
<div class="center panel" role="dialog" aria-label="Victory"><h1>Unplugged!</h1>
  <p>The Suck-o-Tron 9000 is scrap and the nap spot is yours again. You won this Run${run.canContinue ? '' : ', with your very last breath'}.</p>
  ${tally(run)}
  ${payment(paid)}
  ${choices}</div>`;

const RESULT_CHOICES = `<div class="stack">
    <button class="btn primary" data-action="restart">Try again</button>
    <button class="btn" data-action="quit">Back to title</button>
  </div>`;

export const resultScreen = (run: Run, paid: Payment, choices = RESULT_CHOICES) => `<div class="scrim"></div>
<div class="center panel" role="dialog" aria-label="${run.endless ? 'Endless Mode over' : 'Defeat'}"><h1>${run.endless ? 'What a Run!' : 'Bonked!'}</h1>
  <p>${run.endless ? 'You won, and then kept going. Legend has it the rats still talk about it.' : run.boss ? 'So close! It already looks smug about it.' : 'The rats are flexing over your nap spot.'}</p>
  ${tally(run)}
  ${payment(paid)}
  ${choices}</div>`;
