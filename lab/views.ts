import { CHARACTERS } from '../src/sim/content.ts';
import type { Run } from '../src/sim/run.ts';
import { OFFICIAL } from '../src/sim/balance.ts';
import { clock } from '../src/ui/menu.ts';
import { DOMAINS, PARAMETERS, read, type Domain, type Parameter } from './catalog.ts';
import type { Draft } from './draft.ts';
import { scenarioOf, SCENARIOS, type Scenario, type ScenarioId } from './scenarios.ts';
import { SPEEDS, type Speed, type SpeedMeter } from './speed.ts';
import { CATS, type Setup } from './setup.ts';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Typed and pasted text is shown, never read as markup. */
export const text = (value: unknown) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const problems = (all: readonly string[]) => (all.length ? `<p class="problems" role="alert">${text(all.join('\n'))}</p>` : '');

const status = (notice: string) => notice && `<p role="status" class="notice">${text(notice)}</p>`;

/** What the parameter list shows, before a Run or during one. */
export interface List {
  draft: Draft;
  open: ReadonlySet<Domain>;
  query: string;
  /** The Run being changed, if there is one. */
  run?: Run;
}

function parameter(p: Parameter, { draft, run }: List): string {
  const typed = draft.values[p.path];
  const official = read(OFFICIAL, p.path);
  const id = `param:${p.path}`;
  return `<div class="param${typed === undefined ? '' : ' changed'}">
    <label for="${id}"><b>${p.name}</b><small>${p.description}</small><small>Official ${official}${run ? `, now ${read(run.balance, p.path)}` : ''}, from ${p.min} to ${p.max}${p.integer ? ', whole' : ''}</small>${run && p.restart ? '<small class="restart">Needs a new Run. This one keeps its value.</small>' : ''}</label>
    <span class="value"><input id="${id}" data-field="${id}" inputmode="decimal" autocomplete="off" value="${text(typed ?? official)}" /><small>${p.unit}</small>
    <button class="btn" data-action="reset:${p.path}" aria-label="Reset ${p.name}">Reset</button></span>
  </div>`;
}

function domain(id: Domain, list: List): string {
  const { draft } = list;
  const open = list.open.has(id);
  const all = PARAMETERS.filter((p) => p.domain === id);
  const changed = all.filter((p) => draft.values[p.path] !== undefined).length;
  return `<button class="btn domain" data-action="domain:${id}" aria-expanded="${open}">${DOMAINS[id]}<small>${changed ? `${changed} changed of ${all.length}` : all.length}</small></button>
    ${open ? all.map((p) => parameter(p, list)).join('') : ''}`;
}

/** Groups to open, or everything that mentions all the words of a search. */
export function parameters(list: List): string {
  const words = list.query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return (Object.keys(DOMAINS) as Domain[]).map((id) => domain(id, list)).join('');
  const found = PARAMETERS.filter((p) => words.every((word) => `${DOMAINS[p.domain]} ${p.name} ${p.description}`.toLowerCase().includes(word)));
  return `<p role="status">${found.length} of ${PARAMETERS.length} parameters</p>${found.map((p) => parameter(p, list)).join('')}`;
}

const search = (list: List) => `<div><h2><label for="search">Parameters</label></h2>
  <input id="search" data-field="search" type="search" placeholder="Search by name or description" autocomplete="off" value="${text(list.query)}" />
  <div class="params">${parameters(list)}</div></div>`;

/** What a scenario hands over ready-made. */
function given({ level, chests, crowd }: Scenario): string {
  if (level === 1) return '';
  return `Set up, not played: level ${level} with a Build chosen from ordinary offers, loot of ${chests} Chests${crowd ? `, ${crowd} enemies around` : ''}. Defeats start at zero.`;
}

export function setupView(list: List, wrong: readonly string[], notice = ''): string {
  const { draft } = list;
  return `<div class="scrim"></div><section class="center panel lab" aria-label="Debug Lab">
    <h1>Debug Lab</h1>
    <p>A real Run with temporary rules. Nothing here is saved or paid.</p>
    <div class="lab-body">
      ${problems(wrong)}${status(notice)}
      <div><h2>Character</h2><div class="lab-row">${CATS.map((id) => `<button class="btn" data-action="cat:${id}" aria-pressed="${id === draft.character}">${CHARACTERS[id].name}</button>`).join('')}</div></div>
      <div><h2>Scenario</h2><div class="lab-row">${(Object.keys(SCENARIOS) as ScenarioId[]).map((id) => `<button class="btn" data-action="scenario:${id}" aria-pressed="${id === draft.scenario}">${SCENARIOS[id].name}</button>`).join('')}</div>
        <p class="about">${scenarioOf(draft.scenario).about} ${given(scenarioOf(draft.scenario))}</p></div>
      <div><h2><label for="seed">Seed</label></h2><div class="lab-row"><input id="seed" data-field="seed" inputmode="numeric" autocomplete="off" value="${text(draft.seed)}" /><button class="btn" data-action="roll">New seed</button></div></div>
      ${search(list)}
    </div>
    <div class="lab-foot"><button class="btn primary" data-action="start">Start Run</button><button class="btn" data-action="import">Use a preset</button><button class="btn" data-action="reset">Reset all parameters</button></div>
  </section>`;
}

export function tuneView(list: List, wrong: readonly string[]): string {
  return `<div class="scrim"></div><section class="center panel lab" aria-label="Change parameters">
    <h1>Change parameters</h1>
    <p>Applies to this Run from its next step. Enemies already here keep their health.</p>
    <div class="lab-body">${problems(wrong)}${search(list)}</div>
    <div class="lab-foot"><button class="btn primary" data-action="apply">Apply</button><button class="btn" data-action="reset">Reset all parameters</button><button class="btn" data-action="discard">Back without applying</button></div>
  </section>`;
}

/** Where the Run came from, so nobody mistakes a set-up state for something that was played. */
const origin = ({ scenario, seed }: Setup, startedAt: number) => `Debug Lab, seed ${seed}, ${scenarioOf(scenario).name} scenario${startedAt ? ` set up at ${clock(startedAt)}` : ''}.`;

export function pauseView(run: Run, setup: Setup, startedAt: number, speed: Speed, notice = ''): string {
  return `<div class="scrim"></div><section class="center panel" aria-label="Paused">
    <h1>Paused</h1>
    <p>${origin(setup, startedAt)} The clock shows ${clock(run.time)}.</p>
    ${status(notice)}
    <div class="stack">
      <button class="btn primary" data-action="resume">Resume</button>
      <div class="speeds" role="group" aria-label="Speed">${SPEEDS.map((s) => `<button class="btn" data-action="speed:${s}" aria-pressed="${s === speed}">${s}×</button>`).join('')}</div>
      <button class="btn" data-action="tune">Change parameters</button>
      <button class="btn" data-action="export">Share preset</button>
      <button class="btn" data-action="restart">Start over</button>
      <button class="btn" data-action="setup">Change setup</button>
    </div>
  </section>`;
}

export function resultView(run: Run, setup: Setup, startedAt: number): string {
  const won = run.phase === 'victory';
  return `<div class="scrim"></div><section class="center panel" aria-label="Result">
    <h1>${won ? 'Boss beaten' : 'Defeat'}</h1>
    <p>${origin(setup, startedAt)} Nothing was paid.</p>
    <dl class="tally"><dt>Clock</dt><dd>${clock(run.time)}</dd><dt>Played</dt><dd>${clock(run.time - startedAt)}</dd><dt>Level</dt><dd>${run.level}</dd><dt>Bonked</dt><dd>${run.kills}</dd></dl>
    <div class="stack">
      <button class="btn primary" data-action="restart">Start over</button>
      <button class="btn" data-action="export">Share preset</button>
      ${run.canContinue ? '<button class="btn" data-action="endless">Continue in Endless Mode</button>' : ''}
      <button class="btn" data-action="setup">Change setup</button>
    </div>
  </section>`;
}

const page = (title: string, about: string, body: string, buttons: string) => `<div class="scrim"></div><section class="center panel lab" aria-label="${title}">
    <h1>${title}</h1>
    <p>${about}</p>
    <div class="lab-body">${body}</div>
    <div class="lab-foot">${buttons}<button class="btn" data-action="back">Back</button></div>
  </section>`;

export const exportView = (preset: string, changed: boolean, notice = '') => page(
  'Share preset',
  'Begins the same Run again: rules, seed, Character and scenario. It does not replay what you did in it.' + (changed ? ' Parameters changed since are only listed. To share a preset that begins with them, start over first.' : ''),
  `${status(notice)}<textarea aria-label="Preset" data-field="export" readonly rows="8">${text(preset)}</textarea>`,
  '<button class="btn primary" data-action="copy">Copy</button>',
);

export const importView = (pasted: string, wrong: readonly string[]) => page(
  'Use a preset',
  'Paste all of it. It replaces the setup, and a Run begins only when you start one.',
  `${problems(wrong)}<textarea aria-label="Preset" data-field="import" rows="8" spellcheck="false" autocapitalize="off" autocomplete="off">${text(pasted)}</textarea>`,
  '<button class="btn primary" data-action="load">Use preset</button><button class="btn" data-action="paste">Paste</button>',
);

/** Asked and reached are different things: a busy device takes fewer steps than asked. */
export function speedText(asked: Speed, reached: SpeedMeter['reached']): string {
  return `Speed ${asked}× asked, ${reached ? `${reached.speed.toFixed(1)}× reached (${Math.round(reached.stepsPerSecond)} steps/s)` : 'measuring'}`;
}
