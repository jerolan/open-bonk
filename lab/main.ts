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
import { toSetup, type Draft } from './draft.ts';
import type { ScenarioId } from './scenarios.ts';
import { createRun, MAX_SEED, type Setup } from './setup.ts';
import { pauseView, resultView, setupView } from './views.ts';

type Screen = 'setup' | 'playing' | 'levelup' | 'paused' | 'result';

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

function enter(next: Screen): void {
  screen = next;
  stage.enter(next === 'playing');
  if (next !== 'playing') keyboard.releasePointer();
}

// --- Setup --------------------------------------------------------------------

function showSetup({ focus, problems = [] }: { focus?: string; problems?: readonly string[] } = {}): void {
  const scroll = overlay.querySelector('.lab-body')?.scrollTop ?? 0;
  enter('setup');
  goBack = () => {};
  run = undefined;
  hud.clear();
  renderer.setCharacters([draft.character]);
  // What is wrong must not hide in a closed group.
  if (problems.length) for (const p of PARAMETERS) if (p.path in draft.values) openDomains.add(p.domain);
  menu.show(setupView(draft, problems, openDomains), onSetup, { focus: focus ?? 'start' });
  // Whoever just caused a problem should see it.
  overlay.querySelector('.lab-body')!.scrollTop = problems.length ? 0 : scroll;
}

function onSetup(action: string): void {
  const [name, value] = action.split(':');
  if (name === 'start') return attempt(() => toSetup(draft));
  if (name === 'cat') draft.character = value as CharacterId;
  if (name === 'scenario') draft.scenario = value as ScenarioId;
  if (name === 'roll') draft.seed = String(Math.floor(Math.random() * MAX_SEED));
  if (name === 'domain' && !openDomains.delete(value as Domain)) openDomains.add(value as Domain);
  if (name === 'reset') {
    if (value) delete draft.values[value];
    else draft.values = {};
  }
  showSetup({ focus: action });
}

/** Starts a Run, or stays exactly where it was and says why not. */
function attempt(from: () => Setup): void {
  try {
    const wanted = from();
    begin(createRun(wanted), wanted);
  } catch (e) {
    if (!(e instanceof InvalidSetup)) throw e;
    showSetup({ problems: e.problems });
  }
}

const field = (target: EventTarget | null) => (target instanceof HTMLInputElement ? target : undefined);

overlay.addEventListener('input', (e) => {
  const input = field(e.target);
  const [name, path] = input?.dataset.field?.split(':') ?? [];
  if (name === 'seed') draft.seed = input!.value;
  if (name === 'param') draft.values[path] = input!.value;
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
      if (typing && type === 'keydown' && e.code === 'Enter' && screen === 'setup') onSetup('start');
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

function pause(): void {
  if (!run || (screen !== 'playing' && screen !== 'levelup' && screen !== 'paused')) return;
  enter('paused');
  goBack = resume;
  menu.show(pauseView(run, setup!, startedAt), (action) => {
    stage.claimAlone();
    if (action === 'resume') resume();
    if (action === 'restart') restart();
    if (action === 'setup') showSetup();
  });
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

function play(active: Run, sampled: Sampled, dt: number): void {
  if (stage.steer(sampled, dt)) return pause();
  stage.advance(active, dt);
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
  else if (screen === 'playing' && run) play(run, sampled, dt);
  else if (screen === 'levelup' && run) {
    if (stage.updateLevelUp(run, sampled)) pause();
  } else updateMenu(sampled);
  stage.draw(run, dt, { frozen: screen === 'paused' || screen === 'levelup' });
  stage.measure(run, interval, performance.now() - started);
}

/** Read-only, for browser checks. */
const lab = {
  snapshot: () => ({
    screen,
    runsStarted,
    setup: structuredClone(setup),
    startedAt,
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
