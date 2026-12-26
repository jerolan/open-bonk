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
import { createRun, MAX_SEED, type Setup } from './setup.ts';
import { SpeedMeter, type Speed } from './speed.ts';
import { retune } from './tune.ts';
import { parameters, pauseView, resultView, setupView, speedText, tuneView } from './views.ts';

type Screen = 'setup' | 'playing' | 'levelup' | 'paused' | 'tune' | 'result';

/** The settings of a new player. The lab never opens the save of this browser. */
const settings = freshSave(matchMedia('(prefers-reduced-motion: reduce)').matches).settings;
const stage = new Stage({ settings: () => settings, choose: chooseUpgrade, interrupt: () => pause() });
const { overlay, menu, keyboard, renderer, hud, touch } = stage;

let screen: Screen = 'setup';
let run: Run | undefined;
/** How the current Run began, so starting over repeats exactly that. */
let setup: Setup | undefined;
/** The clock when the current Run began. What came before was set up, not played. */
let startedAt = 0;
let runsStarted = 0;
let goBack: () => void = () => {};

const draft: Draft = { character: 'taiga', seed: '1', scenario: 'baseline', values: {} };
const openDomains = new Set<Domain>(['progression']);
let query = '';
const list = () => ({ draft, open: openDomains, query, run });

let speed: Speed = 1;
const meter = new SpeedMeter();
const speedLine = document.querySelector<HTMLElement>('#speed')!;

function enter(next: Screen): void {
  screen = next;
  stage.enter(next === 'playing');
  meter.reset();
  speedLine.hidden = next !== 'playing';
  if (next !== 'playing') keyboard.releasePointer();
}

// --- Setup --------------------------------------------------------------------

function showSetup({ focus, problems = [] }: { focus?: string; problems?: readonly string[] } = {}): void {
  enter('setup');
  goBack = () => {};
  run = undefined;
  hud.clear();
  renderer.setCharacters([draft.character]);
  showForm((list) => setupView(list, problems), onSetup, focus ?? 'start', problems);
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

const field = (target: EventTarget | null) => (target instanceof HTMLInputElement ? target : undefined);

overlay.addEventListener('input', (e) => {
  const input = field(e.target);
  const [name, path] = input?.dataset.field?.split(':') ?? [];
  if (name === 'seed') draft.seed = input!.value;
  if (name === 'param') draft.values[path] = input!.value;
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
      if (!typing || typing.type === 'search' || type !== 'keydown' || e.code !== 'Enter') return;
      if (screen === 'setup') start();
      if (screen === 'tune') apply();
    },
    { capture: true },
  );
}

// --- Run ------------------------------------------------------------------------

function begin(next: Run, from: Setup): void {
  run = next;
  setup = from;
  startedAt = next.time;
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
      speed = Number(action.slice(6)) as Speed;
      pause({ focus: action, notice });
    }
    if (action === 'tune') {
      draft.values = valuesOf(setup!.overrides);
      showTune();
    }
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
      setup = tuned.setup;
      draft.values = valuesOf(setup.overrides);
      if (!tuned.waiting.length) return resume();
      pause({ focus: 'restart', notice: `Applied. Start over to use: ${tuned.waiting.join(', ')}.` });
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

function showResult(finished: Run): void {
  enter('result');
  goBack = () => {};
  menu.show(
    resultView(finished, setup!, startedAt),
    (action) => {
      if (action === 'restart') restart();
      if (action === 'setup') showSetup();
      if (action === 'endless') {
        finished.continueEndless();
        resume();
      }
    },
    { guardMs: 600 },
  );
}

function play(active: Run, sampled: Sampled, dt: number, interval: number): void {
  if (stage.steer(sampled, dt)) return pause();
  meter.record(interval, stage.advance(active, dt, speed));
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
  stage.draw(run, dt, { frozen: screen === 'paused' || screen === 'tune' || screen === 'levelup' });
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
