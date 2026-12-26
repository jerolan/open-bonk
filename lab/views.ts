import { CHARACTERS } from '../src/sim/content.ts';
import type { Run } from '../src/sim/run.ts';
import { OFFICIAL } from '../src/sim/balance.ts';
import { clock } from '../src/ui/menu.ts';
import { DOMAINS, PARAMETERS, read, type Domain, type Parameter } from './catalog.ts';
import type { Draft } from './draft.ts';
import { scenarioOf, SCENARIOS, type Scenario, type ScenarioId } from './scenarios.ts';
import { CATS, type Setup } from './setup.ts';

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/** Typed and pasted text is shown, never read as markup. */
export const text = (value: unknown) => String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]);

const problems = (all: readonly string[]) => (all.length ? `<p class="problems" role="alert">${text(all.join('\n'))}</p>` : '');

function parameter(p: Parameter, typed: string | undefined): string {
  const official = read(OFFICIAL, p.path);
  const id = `param:${p.path}`;
  return `<div class="param${typed === undefined ? '' : ' changed'}">
    <label for="${id}"><b>${p.name}</b><small>${p.description}</small><small>Official ${official}, from ${p.min} to ${p.max}${p.integer ? ', whole' : ''}</small></label>
    <span class="value"><input id="${id}" data-field="${id}" inputmode="decimal" autocomplete="off" value="${text(typed ?? official)}" /><small>${p.unit}</small>
    <button class="btn" data-action="reset:${p.path}" aria-label="Reset ${p.name}">Reset</button></span>
  </div>`;
}

function domain(id: Domain, draft: Draft, open: boolean): string {
  const all = PARAMETERS.filter((p) => p.domain === id);
  const changed = all.filter((p) => draft.values[p.path] !== undefined).length;
  return `<button class="btn domain" data-action="domain:${id}" aria-expanded="${open}">${DOMAINS[id]}<small>${changed ? `${changed} changed of ${all.length}` : all.length}</small></button>
    ${open ? all.map((p) => parameter(p, draft.values[p.path])).join('') : ''}`;
}

/** What a scenario hands over ready-made. */
function given({ level, chests, crowd }: Scenario): string {
  if (level === 1) return '';
  return `Set up, not played: level ${level} with a Build chosen from ordinary offers, loot of ${chests} Chests${crowd ? `, ${crowd} enemies around` : ''}. Defeats start at zero.`;
}

export function setupView(draft: Draft, wrong: readonly string[], open: ReadonlySet<Domain>): string {
  return `<div class="scrim"></div><section class="center panel lab" aria-label="Debug Lab">
    <h1>Debug Lab</h1>
    <p>A real Run with temporary rules. Nothing here is saved or paid.</p>
    <div class="lab-body">
      ${problems(wrong)}
      <div><h2>Character</h2><div class="lab-row">${CATS.map((id) => `<button class="btn" data-action="cat:${id}" aria-pressed="${id === draft.character}">${CHARACTERS[id].name}</button>`).join('')}</div></div>
      <div><h2>Scenario</h2><div class="lab-row">${(Object.keys(SCENARIOS) as ScenarioId[]).map((id) => `<button class="btn" data-action="scenario:${id}" aria-pressed="${id === draft.scenario}">${SCENARIOS[id].name}</button>`).join('')}</div>
        <p class="about">${scenarioOf(draft.scenario).about} ${given(scenarioOf(draft.scenario))}</p></div>
      <div><h2><label for="seed">Seed</label></h2><div class="lab-row"><input id="seed" data-field="seed" inputmode="numeric" autocomplete="off" value="${text(draft.seed)}" /><button class="btn" data-action="roll">New seed</button></div></div>
      <div><h2>Parameters</h2>${(Object.keys(DOMAINS) as Domain[]).map((id) => domain(id, draft, open.has(id))).join('')}</div>
    </div>
    <div class="lab-foot"><button class="btn primary" data-action="start">Start Run</button><button class="btn" data-action="reset">Reset all parameters</button></div>
  </section>`;
}

/** Where the Run came from, so nobody mistakes a set-up state for something that was played. */
const origin = ({ scenario, seed }: Setup, startedAt: number) => `Debug Lab, seed ${seed}, ${scenarioOf(scenario).name} scenario${startedAt ? ` set up at ${clock(startedAt)}` : ''}.`;

export function pauseView(run: Run, setup: Setup, startedAt: number): string {
  return `<div class="scrim"></div><section class="center panel" aria-label="Paused">
    <h1>Paused</h1>
    <p>${origin(setup, startedAt)} The clock shows ${clock(run.time)}.</p>
    <div class="stack">
      <button class="btn primary" data-action="resume">Resume</button>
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
      ${run.canContinue ? '<button class="btn" data-action="endless">Continue in Endless Mode</button>' : ''}
      <button class="btn" data-action="setup">Change setup</button>
    </div>
  </section>`;
}
