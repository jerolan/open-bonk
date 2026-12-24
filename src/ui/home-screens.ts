import { QUALITIES, type Quality } from '../render/quality.ts';
import type { SaveData, SaveProblem, Settings } from '../save.ts';
import { MODIFIERS } from '../sim/content.ts';
import type { ModifierId } from '../sim/types.ts';
import { bonusOf, UNLOCKS } from '../unlocks.ts';
import { icon } from './icons.ts';

const CAMERA_SPEEDS = [
  [0.6, 'Slow'],
  [1, 'Normal'],
  [1.5, 'Fast'],
  [2.2, 'Very fast'],
] as const;

const speedName = (speed: number) => CAMERA_SPEEDS.find(([value]) => value === speed)?.[1] ?? `${Math.round(speed * 100)}%`;

const QUALITY: Record<Quality, { name: string; text: string }> = {
  auto: { name: 'Auto', text: 'Draws less detail only while this device struggles.' },
  high: { name: 'High', text: 'Always full detail.' },
  low: { name: 'Low', text: 'Chunkier picture and fewer flying bits. Same Run.' },
};

type Toggle = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];

const TOGGLES: Record<Toggle, { name: string; text: string }> = {
  cameraAssist: { name: 'Camera assist', text: 'The camera follows behind you as you move.' },
  invertY: { name: 'Invert vertical look', text: 'Up looks down, for touch, mouse and sticks.' },
  calmEffects: { name: 'Calm effects', text: 'No screen shake and fewer flying bits.' },
  largeText: { name: 'Large text', text: 'Makes every menu and label bigger.' },
};

/** Applies one press on the Settings screen. */
export function changeSetting(settings: Settings, action: string): void {
  if (action === 'cameraSpeed') {
    const next = CAMERA_SPEEDS.find(([value]) => value > settings.cameraSpeed) ?? CAMERA_SPEEDS[0];
    settings.cameraSpeed = next[0];
  } else if (action === 'quality') {
    settings.quality = QUALITIES[(QUALITIES.indexOf(settings.quality) + 1) % QUALITIES.length];
  } else if (action in TOGGLES) {
    settings[action as Toggle] = !settings[action as Toggle];
  }
}

const toggle = (settings: Settings, id: Toggle) =>
  `<button class="btn" data-action="${id}" aria-pressed="${settings[id]}">${TOGGLES[id].name}: ${settings[id] ? 'On' : 'Off'}<small>${TOGGLES[id].text}</small></button>`;

const back = '<button class="btn" data-action="back">Back</button>';

export const settingsScreen = (settings: Settings) => `<div class="scrim light"></div>
<div class="center panel" role="dialog" aria-label="Settings"><h1>Settings</h1>
  <div class="stack">
    ${toggle(settings, 'cameraAssist')}
    <button class="btn" data-action="cameraSpeed">Camera speed: ${speedName(settings.cameraSpeed)}<small>For touch, mouse, keys and sticks.</small></button>
    ${toggle(settings, 'invertY')}
    ${toggle(settings, 'calmEffects')}
    ${toggle(settings, 'largeText')}
    <button class="btn" data-action="quality">Graphics: ${QUALITY[settings.quality].name}<small>${QUALITY[settings.quality].text}</small></button>
    ${back}
  </div></div>`;

const percent = (fraction: number) => `+${Math.round(fraction * 100)}%`;

export const challengesScreen = (chosen: readonly ModifierId[]) => `<main class="title select">
  <h1 class="outlined">Challenges</h1>
  <p class="lede outlined">Entirely optional. They make a Run harder and pay more Sardines; nothing else needs them.</p>
  <div class="stack">${(Object.keys(MODIFIERS) as ModifierId[])
    .map((id) => {
      const on = chosen.includes(id);
      return `<button class="btn toggle" data-action="${id}" aria-pressed="${on}"><b>${MODIFIERS[id].name}: ${on ? 'On' : 'Off'}</b><small>${MODIFIERS[id].text} ${percent(MODIFIERS[id].bonus)} Sardines.</small></button>`;
    })
    .join('')}
    ${back}</div>
  <p class="keys outlined" role="status">${chosen.length ? `Your next Run pays ${percent(bonusOf(chosen))} Sardines.` : 'Your next Run is a normal one.'}</p>
</main>`;

/** A line for screens where a Run is about to start. */
export const activeChallenges = (chosen: readonly ModifierId[]) =>
  chosen.length ? `<p class="challenge">${chosen.map((id) => MODIFIERS[id].name).join(' + ')}: ${percent(bonusOf(chosen))} Sardines</p>` : '';

export const unlocksScreen = ({ sardines, unlocks }: SaveData) => `<main class="title shop">
  <h1 class="outlined">Unlocks</h1>
  <p class="purse outlined">${icon('sardine')} <b>${sardines}</b> Sardines</p>
  <p class="lede outlined">New ways to begin a Run, never a stronger cat. Every Run earns Sardines, won or lost.</p>
  <div class="grid">${UNLOCKS.map((u) => {
    const owned = unlocks.includes(u.id);
    const missing = u.price - sardines;
    const state = owned ? 'Unlocked' : missing > 0 ? `${u.price} <span>(${missing} more)</span>` : `${u.price}: unlock`;
    return `<button class="btn good ${owned ? 'owned' : missing > 0 ? 'dear' : ''}" data-action="${u.id}" aria-disabled="${owned || missing > 0}">${icon(u.item ?? u.hat!)}<span><b>${u.name}</b><small>${u.text}</small><em>${state}</em></span></button>`;
  }).join('')}</div>
  ${back}
</main>`;

export const saveNotice = (problem: SaveProblem | null) =>
  problem === 'unreadable'
    ? '<p class="notice panel" role="alert"><b>Part of your save was damaged.</b> Everything readable was recovered and a copy of the original was kept.</p>'
    : problem === 'unavailable'
      ? '<p class="notice panel" role="alert"><b>This browser is not letting the game save.</b> You can play, but progress ends with this tab.</p>'
      : '';
