import { deviceName, KEYBOARD } from '../input/devices.ts';
import type { PlayerSlots } from '../input/slots.ts';
import { CHARACTERS, WEAPONS } from '../sim/content.ts';
import type { Run } from '../sim/run.ts';
import type { CharacterId } from '../sim/types.ts';
import { icon } from './icons.ts';
import { clock } from './menu.ts';

const assistButton = (on: boolean) =>
  `<button class="btn" data-action="assist" aria-pressed="${on}">Camera assist: ${on ? 'On' : 'Off'}<small>The camera follows behind you as you move.</small></button>`;

export const titleScreen = (cameraAssist: boolean) => `<main class="title">
  <h1 class="logo outlined"><span>open</span>BONK</h1>
  <p class="lede outlined">The forest is full of gym rats. Four cats have had enough. Survive 20 minutes, then unplug whatever is humming in there.</p>
  <div class="stack">
    <button class="btn primary" data-action="solo">Solo Run</button>
    <button class="btn" data-action="coop">Local Co-op<small>Two players, one screen, one very messy forest.</small></button>
    ${assistButton(cameraAssist)}
  </div>
  <p class="keys outlined"><kbd>WASD</kbd> move · <kbd>Mouse</kbd> or <kbd>Q</kbd> <kbd>E</kbd> camera<br /><kbd>Space</kbd> jump · <kbd>Shift</kbd> dodge · <kbd>Esc</kbd> pause<br />Controller: sticks, <kbd>A</kbd> jump, <kbd>B</kbd> dodge<br />Attacks are automatic.</p>
</main>`;

const startingItem = (id: CharacterId) => {
  const { startingItem: weapon } = CHARACTERS[id];
  return `<span class="item">${icon(weapon)}<span><b>${WEAPONS[weapon].name}</b><small>${WEAPONS[weapon].levels[0]}</small></span></span>`;
};

export const characterScreen = () => `<main class="title select">
  <h1 class="outlined">Pick your cat</h1>
  <div class="stack">${(Object.keys(CHARACTERS) as CharacterId[])
    .map((id) => `<button class="btn" data-action="pick:${id}"><b>${CHARACTERS[id].name}</b><small>${CHARACTERS[id].tagline}</small>${startingItem(id)}</button>`)
    .join('')}</div>
  <p class="keys outlined">Every cat can find every Weapon later.<br /><kbd>Backspace</kbd> or <kbd>B</kbd> to go back</p>
</main>`;

export const lobbyScreen = (slots: PlayerSlots, picks: CharacterId[]) => `<div class="center panel wide low" role="dialog" aria-label="Local Co-op">
  <h1>Who is playing?</h1>
  <div class="seats">${slots.owners
    .map(
      (owner, i) => `<section class="seat p${i + 1}" aria-label="Player ${i + 1}"><b>Player ${i + 1}</b>
      ${
        owner
          ? `<div class="picker"><button class="btn" data-action="previous:${i}" aria-label="Previous cat">◀</button><strong>${CHARACTERS[picks[i]].name}</strong><button class="btn" data-action="next:${i}" aria-label="Next cat">▶</button></div>
             <small>${CHARACTERS[picks[i]].tagline}</small>${startingItem(picks[i])}
             <small>${deviceName(owner)} · <kbd>${owner === KEYBOARD ? 'Backspace' : 'B'}</kbd> to leave</small>`
          : `<span>Press <kbd>A</kbd> or <kbd>Enter</kbd></span><small>on the device you want to use</small>`
      }
    </section>`,
    )
    .join('')}</div>
  <div class="stack">
    <button class="btn primary" data-action="start" ${slots.full ? '' : 'disabled'}>${slots.full ? 'Start Run' : 'Waiting for players'}</button>
    <button class="btn" data-action="quit">Back to title<small>Esc, or B before joining</small></button>
  </div>
</div>`;

export function pauseScreen(slots: PlayerSlots, cameraAssist: boolean): string {
  const missing = slots.owners.indexOf(null) + 1;
  const notice = missing
    ? `<p class="notice" role="alert"><b>Player ${missing} lost their controller.</b> Reconnect it and press <kbd>A</kbd>, or press <kbd>Enter</kbd> to use the keyboard.</p>`
    : '';
  return `<div class="scrim"></div><div class="center panel" role="dialog" aria-label="Paused"><h1>Paused</h1>${notice}
    <div class="stack">
      <button class="btn primary" data-action="resume">${missing ? 'Continue anyway' : 'Resume'}</button>
      ${assistButton(cameraAssist)}
      <button class="btn" data-action="restart">Restart Run</button>
      <button class="btn" data-action="quit">Quit to title</button>
    </div></div>`;
}

const tally = (run: Run) => `<dl class="tally"><dt>Survived</dt><dd>${clock(run.time)}</dd><dt>Bonked</dt><dd>${run.kills}</dd><dt>Level</dt><dd>${run.level}</dd>${
  run.waves.bossesBeaten ? `<dt>Vacuums unplugged</dt><dd>${run.waves.bossesBeaten}</dd>` : ''
}</dl>`;

export const victoryScreen = (run: Run) => `<div class="scrim light"></div>
<div class="center panel" role="dialog" aria-label="Victory"><h1>Unplugged!</h1>
  <p>The Suck-o-Tron 9000 is scrap and the nap spot is yours again. You won this Run.</p>
  ${tally(run)}
  <div class="stack">
    <button class="btn primary" data-action="endless">Endless Mode<small>Keep your Build. The forest only gets angrier.</small></button>
    <button class="btn" data-action="restart">New Run</button>
    <button class="btn" data-action="quit">Back to title</button>
  </div></div>`;

export const resultScreen = (run: Run) => `<div class="scrim"></div>
<div class="center panel" role="dialog" aria-label="${run.endless ? 'Endless Mode over' : 'Defeat'}"><h1>${run.endless ? 'What a Run!' : 'Bonked!'}</h1>
  <p>${run.endless ? 'You won, and then kept going. Legend has it the rats still talk about it.' : run.boss ? 'So close! It already looks smug about it.' : 'The rats are flexing over your nap spot.'}</p>
  ${tally(run)}
  <div class="stack">
    <button class="btn primary" data-action="restart">Try again</button>
    <button class="btn" data-action="quit">Back to title</button>
  </div></div>`;
