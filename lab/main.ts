import '../src/ui/style.css';
import './lab.css';
import { KEYBOARD, merge, type Sampled } from '../src/input/devices.ts';
import { PlayerSlots } from '../src/input/slots.ts';
import { present } from '../src/present.ts';
import { freshSave } from '../src/save.ts';
import type { Run } from '../src/sim/run.ts';
import type { CharacterId } from '../src/sim/types.ts';
import { Stage } from '../src/stage.ts';
import { InvalidSetup, PARAMETERS, type Domain } from './catalog.ts';
import { toSetup, valuesOf, type Draft } from './draft.ts';
import type { ScenarioId } from './scenarios.ts';
import { change, fromPreset, observe, toPreset, type Change } from './preset.ts';
import { createRun, MAX_SEED, type Setup } from './setup.ts';
import { SpeedMeter, type Speed } from './speed.ts';
import { retune } from './tune.ts';
import { exportView, importView, parameters, pauseView, resultView, setupView, speedText, tuneView } from './views.ts';

declare const __BUILD__: string;

type Screen = 'setup' | 'playing' | 'levelup' | 'paused' | 'tune' | 'export' | 'import' | 'result';

/** The settings of a new player. The lab never opens the save of this browser. */
const settings = freshSave(matchMedia('(prefers-reduced-motion: reduce)').matches).settings;
const stage = new Stage({ settings: () => settings, choose: chooseUpgrade, interrupt: () => pause() });
const { overlay, menu, keyboard, renderer, hud, touch } = stage;

let screen: Screen = 'setup';
let run: Run | undefined;
/** How the next Run begins when somebody starts over. Tuning changes it. */
let setup: Setup | undefined;
/** The clock when the current Run began. What came before was set up, not played. */
let startedAt = 0;
/** How the current Run began, what was applied to it since, and what of that it cannot use. */
let began: Setup | undefined;
let changes: Change[] = [];
let waiting: string[] = [];
let runsStarted = 0;
let goBack: () => void = () => {};

const draft: Draft = { character: 'taiga', seed: '1', scenario: 'baseline', values: {} };
const openDomains = new Set<Domain>(['progression']);
let query = '';
const list = () => ({ draft, open: openDomains, query, run });

let speed: Speed = 1;
const meter = new SpeedMeter();
/** Kept while a menu is open, when the meter has nothing to measure. */
let reached: number | undefined;
const speedLine = document.querySelector<HTMLElement>('#speed')!;

function enter(next: Screen): void {
  screen = next;
  stage.enter(next === 'playing');
  meter.reset();
  speedLine.hidden = next !== 'playing';
  if (next !== 'playing') keyboard.releasePointer();
}

// --- Setup --------------------------------------------------------------------

function showSetup({ focus, problems = [], notice }: { focus?: string; problems?: readonly string[]; notice?: string } = {}): void {
  enter('setup');
  goBack = () => {};
  run = undefined;
  speed = 1;
  hud.clear();
  renderer.setCharacters([draft.character]);
  showForm((list) => setupView(list, problems, notice), onSetup, focus ?? 'start', problems);
}

function showForm(view: (of: ReturnType<typeof list>) => string, onAction: (action: string) => void, focus: string, problems: readonly string[]): void {
  const scroll = overlay.querySelector('.lab-body')?.scrollTop ?? 0;
  if (problems.length) {
    // What is wrong must not hide in a closed group or behind a search.
    query = '';
    for (const p of PARAMETERS) if (p.path in draft.values) openDomains.add(p.domain);
  }
  menu.show(view(list()), onAction, { focus });
  // Whoever just caused a problem should see it.
  overlay.querySelector('.lab-body')!.scrollTop = problems.length ? 0 : scroll;
}

/** What the parameter list does on its own, wherever it is shown. */
function onList(action: string): void {
  const [name, value] = action.split(':');
  if (name === 'domain' && !openDomains.delete(value as Domain)) openDomains.add(value as Domain);
  if (name === 'reset') {
    if (value) delete draft.values[value];
    else draft.values = {};
  }
}

function onSetup(action: string): void {
  const [name, value] = action.split(':');
  if (name === 'start') return start();
  if (name === 'import') return showImport();
  if (name === 'cat') draft.character = value as CharacterId;
  if (name === 'scenario') draft.scenario = value as ScenarioId;
  if (name === 'roll') draft.seed = String(Math.floor(Math.random() * MAX_SEED));
  onList(action);
  showSetup({ focus: action });
}

/** Does something, or stays exactly where it was and says why not. */
function attempt(action: () => void, refuse: (problems: readonly string[]) => void): void {
  try {
    action();
  } catch (e) {
    if (!(e instanceof InvalidSetup)) throw e;
    refuse(e.problems);
  }
}

function start(): void {
  attempt(
    () => {
      const wanted = toSetup(draft);
      begin(createRun(wanted), wanted);
    },
    (problems) => showSetup({ problems }),
  );
}

const field = (target: EventTarget | null) => (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target : undefined);

overlay.addEventListener('input', (e) => {
  const input = field(e.target);
  const [name, path] = input?.dataset.field?.split(':') ?? [];
  if (name === 'seed') draft.seed = input!.value;
  if (name === 'param') draft.values[path] = input!.value;
  if (name === 'import') pasted = input!.value;
  if (name === 'search') {
    query = input!.value;
    overlay.querySelector('.params')!.innerHTML = parameters(list());
  }
});
// Typing belongs to the field, and Tab to the browser. The game listens to the whole window.
for (const type of ['keydown', 'keyup'] as const) {
  window.addEventListener(
    type,
    (e) => {
      const typing = field(e.target);
      if (!menu.open || !(typing || e.code === 'Tab')) return;
      if (typing && e.code === 'Escape') return typing.blur();
      e.stopPropagation();
      if (!typing || typing.type === 'search' || typing.type === 'textarea' || type !== 'keydown' || e.code !== 'Enter') return;
      if (screen === 'setup') start();
      if (screen === 'tune') apply();
    },
    { capture: true },
  );
}

// --- Presets --------------------------------------------------------------------

let pasted = '';
const area = () => overlay.querySelector('textarea')!;

function showImport(problems: readonly string[] = [], focus = 'load'): void {
  enter('import');
  const leave = () => showSetup({ focus: 'import' });
  goBack = leave;
  menu.show(importView(pasted, problems), (action) => {
    if (action === 'back') leave();
    if (action === 'load') load();
    if (action === 'paste') void paste();
  }, { focus });
}

/** The browser may have no clipboard or refuse it. The field always works. */
async function paste(): Promise<void> {
  try {
    const copied = await navigator.clipboard.readText();
    if (screen !== 'import') return;
    pasted = copied;
    showImport();
  } catch {
    if (screen !== 'import') return;
    showImport(['The browser does not share the clipboard. Paste into the field instead.'], 'paste');
    area().focus();
  }
}

function load(): void {
  attempt(
    () => {
      const { setup: { character, seed, scenario, overrides }, notes } = fromPreset(pasted, __BUILD__);
      Object.assign(draft, { character, seed: String(seed), scenario, values: valuesOf(overrides) } satisfies Draft);
      pasted = '';
      showSetup({ notice: ['Preset ready.', ...notes].join(' ') });
    },
    (problems) => showImport(problems),
  );
}

function showExport(leave: () => void): void {
  const preset = toPreset(began!, __BUILD__, observe(run!, startedAt, { asked: speed, reached }, changes, waiting));
  const show = (notice = '') => menu.show(exportView(preset, changes.length > 0, notice), (action) => {
    if (action === 'back') leave();
    if (action === 'copy') void copy(preset).then((copied) => {
      if (screen !== 'export') return;
      show(copied ? 'Copied.' : 'The browser does not allow copying. The text is selected, so copy it yourself.');
      if (!copied) area().select();
    });
  }, { focus: 'copy' });
  enter('export');
  goBack = leave;
  show();
}

async function copy(preset: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(preset);
    return true;
  } catch {
    area().select();
    return document.execCommand('copy');
  }
}

// --- Run ------------------------------------------------------------------------

function begin(next: Run, from: Setup): void {
  run = next;
  setup = from;
  startedAt = next.time;
  began = from;
  changes = [];
  waiting = [];
  reached = undefined;
  runsStarted++;
  stage.slots = new PlayerSlots(1);
  stage.claimAlone();
  renderer.setCharacters(run.players.map((p) => p.character));
  stage.seat(run, [0]);
  resume();
}

function restart(): void {
  if (setup) begin(createRun(setup), setup);
}

function resume(): void {
  if (run?.phase === 'levelup') return showLevelUp(run);
  enter('playing');
  menu.close();
  keyboard.release();
  stage.captureMouse();
}

function pause({ focus, notice }: { focus?: string; notice?: string } = {}): void {
  if (!run || (screen !== 'playing' && screen !== 'levelup' && screen !== 'paused' && !notice)) return;
  enter('paused');
  goBack = resume;
  menu.show(pauseView(run, setup!, startedAt, speed, notice), (action) => {
    stage.claimAlone();
    if (action.startsWith('speed:')) {
      const asked = Number(action.slice(6)) as Speed;
      // What was measured belongs to the speed it was measured at.
      if (asked !== speed) reached = undefined;
      speed = asked;
      pause({ focus: action, notice });
    }
    if (action === 'tune') {
      draft.values = valuesOf(setup!.overrides);
      showTune();
    }
    if (action === 'export') showExport(() => {
      screen = 'paused';
      pause({ focus: 'export' });
    });
    if (action === 'resume') resume();
    if (action === 'restart') restart();
    if (action === 'setup') showSetup();
  }, { focus });
}

function showTune({ focus = 'apply', problems = [] }: { focus?: string; problems?: readonly string[] } = {}): void {
  enter('tune');
  goBack = discard;
  showForm((list) => tuneView(list, problems), onTune, focus, problems);
}

function onTune(action: string): void {
  if (action === 'apply') return apply();
  if (action === 'discard') return discard();
  onList(action);
  showTune({ focus: action });
}

/** Forgets what was typed and not applied. */
function discard(): void {
  draft.values = valuesOf(setup!.overrides);
  screen = 'paused';
  pause({ focus: 'tune' });
}

function apply(): void {
  attempt(
    () => {
      const tuned = retune(run!, setup!, toSetup(draft).overrides);
      const applied = change(run!.time, setup!.overrides, tuned.setup.overrides);
      if (Object.keys(applied.values).length) changes.push(applied);
      ({ setup, waiting } = tuned);
      draft.values = valuesOf(setup.overrides);
      if (!waiting.length) return resume();
      pause({ focus: 'restart', notice: `Applied. Start over to use: ${waiting.join(', ')}.` });
    },
    (problems) => showTune({ problems }),
  );
}

function showLevelUp(active: Run): void {
  enter('levelup');
  stage.levelUp.open(active, stage.slots, stage.seats);
}

function chooseUpgrade(player: number, index: number): void {
  if (screen !== 'levelup' || !run) return;
  const next = stage.take(run, player, index);
  if (next === 'levelup') showLevelUp(run);
  if (next === 'playing') resume();
}

function showResult(finished: Run, focus?: string): void {
  enter('result');
  goBack = () => {};
  menu.show(
    resultView(finished, setup!, startedAt),
    (action) => {
      if (action === 'restart') restart();
      if (action === 'setup') showSetup();
      if (action === 'export') showExport(() => showResult(finished, 'export'));
      if (action === 'endless') {
        finished.continueEndless();
        resume();
      }
    },
    focus ? { focus } : { guardMs: 600 },
  );
}

function play(active: Run, sampled: Sampled, dt: number, interval: number): void {
  if (stage.steer(sampled, dt)) return pause();
  meter.record(interval, stage.advance(active, dt, speed));
  reached = meter.reached?.speed;
  speedLine.textContent = speedText(speed, meter.reached);
  present(active, stage);
  if (active.phase === 'levelup') showLevelUp(active);
  if (active.phase === 'defeat' || active.phase === 'victory') showResult(active);
}

function updateMenu(sampled: Sampled): void {
  if (screen === 'paused' && (stage.slots.dropMissing(sampled) || stage.claimLostSlots(sampled))) return pause();
  const controls = screen === 'paused' ? merge([stage.slots.owned(sampled), sampled.get(KEYBOARD)!]) : merge(sampled.values());
  if (controls.back || controls.menu) goBack();
  else menu.navigate(controls);
}

stage.applySettings();
let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const interval = now - last;
  last = now;
  const dt = Math.min(0.1, interval / 1000);
  const started = performance.now();
  const sampled = stage.devices.sample(dt);
  // Behind the orientation gate no device can press anything.
  if (stage.mustRotate()) touch.clear();
  else if (screen === 'playing' && run) play(run, sampled, dt, interval);
  else if (screen === 'levelup' && run) {
    if (stage.updateLevelUp(run, sampled)) pause();
  } else updateMenu(sampled);
  stage.draw(run, dt, { frozen: screen === 'paused' || screen === 'export' || screen === 'tune' || screen === 'levelup' });
  stage.measure(run, interval, performance.now() - started);
}

/** Read-only, for browser checks. */
const lab = {
  snapshot: () => ({
    screen,
    runsStarted,
    setup: structuredClone(setup),
    startedAt,
    speed: { asked: speed, reached: meter.reached?.speed },
    run: run && {
      seed: run.seed,
      phase: run.phase,
      time: run.time,
      level: run.level,
      kills: run.kills,
      currency: run.currency,
      purchases: run.purchases,
      enemies: run.enemies.length,
      offer: run.discoveries.offer(run.players[0])?.price,
      boss: run.boss && { hp: run.boss.hp, maxHp: run.boss.maxHp },
      balance: structuredClone(run.balance),
      players: run.players.map(({ character, x, z, hp, stats, weapons, passives, loot }) =>
        structuredClone({ character, x, z, hp, stats, weapons: weapons.map(({ id, level, evolution }) => ({ id, level, evolution })), passives, loot })),
    },
  }),
};
export type Lab = typeof lab;
Object.assign(window, { openBonkLab: lab });

showSetup();
requestAnimationFrame(frame);
