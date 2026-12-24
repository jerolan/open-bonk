import './ui/style.css';
import { FrameStats } from './frame-stats.ts';
import type { Controls } from './input/controls.ts';
import { KeyboardMouse } from './input/keyboard.ts';
import { GameRenderer, type ViewAngles } from './render/renderer.ts';
import { ENEMIES } from './sim/content.ts';
import { Run } from './sim/run.ts';
import { STEP, type PlayerInput } from './sim/types.ts';
import { Hud } from './ui/hud.ts';
import { clock, MenuLayer } from './ui/menu.ts';

type Screen = 'title' | 'playing' | 'paused' | 'result';

const params = new URLSearchParams(location.search);
/** Reproducible layouts for testing: `?seed=7`. */
const fixedSeed = params.has('seed') ? Number(params.get('seed')) : undefined;
/** Fast-forward for regression runs: `?speed=8`. Not real-time evidence. */
const speed = Math.min(20, Math.max(1, Number(params.get('speed')) || 1));

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new GameRenderer(canvas);
const keyboard = new KeyboardMouse(canvas);
const menu = new MenuLayer(document.querySelector('#overlay')!);
const hud = new Hud(document.querySelector('#hud')!);
const frames = new FrameStats();

let screen: Screen = 'title';
let run: Run | undefined;
let views: ViewAngles[] = [];
let latched: PlayerInput[] = [];
let manualLook: number[] = [];
let cameraAssist = true;
let accumulator = 0;
let runsStarted = 0;

function showTitle(): void {
  screen = 'title';
  run = undefined;
  hud.clear();
  keyboard.releasePointer();
  renderer.setCharacters(['taiga']);
  menu.show(
    `<main class="title">
      <h1 class="logo outlined"><span>open</span>BONK</h1>
      <p class="lede outlined">The forest is full of gym rats. Taiga has had enough. Survive, collect Experience, bonk everything.</p>
      <div class="stack">
        <button class="btn primary" data-action="start">Play as Taiga</button>
        ${assistButton()}
      </div>
      <p class="keys outlined"><kbd>WASD</kbd> move · <kbd>Mouse</kbd> or <kbd>Q</kbd> <kbd>E</kbd> camera<br /><kbd>Space</kbd> jump · <kbd>Shift</kbd> dodge · <kbd>Esc</kbd> pause<br />Attacks are automatic.</p>
    </main>`,
    (action) => {
      if (action === 'start') startRun();
      if (action === 'assist') {
        cameraAssist = !cameraAssist;
        showTitle();
        document.querySelector<HTMLElement>('[data-action="assist"]')?.focus();
      }
    },
  );
}

const assistButton = () =>
  `<button class="btn" data-action="assist" aria-pressed="${cameraAssist}">Camera assist: ${cameraAssist ? 'On' : 'Off'}<small>The camera follows behind you as you move.</small></button>`;

function startRun(): void {
  runsStarted++;
  run = new Run({ seed: fixedSeed ?? (Math.random() * 2 ** 31) | 0, players: [{ character: 'taiga' }] });
  views = run.players.map(() => ({ yaw: Math.PI, pitch: 0.38 }));
  latched = run.players.map(() => ({ moveX: 0, moveZ: 0, jump: false, dodge: false }));
  manualLook = run.players.map(() => 0);
  accumulator = 0;
  renderer.setCharacters(run.players.map((p) => p.character));
  hud.build(run);
  frames.reset();
  resume();
}

function resume(): void {
  screen = 'playing';
  menu.close();
  keyboard.release();
  keyboard.capture();
}

function pause(): void {
  if (screen !== 'playing') return;
  screen = 'paused';
  keyboard.releasePointer();
  menu.show(
    `<div class="scrim"></div><div class="center panel" role="dialog" aria-label="Paused"><h1>Paused</h1>
      <div class="stack">
        <button class="btn primary" data-action="resume">Resume</button>
        ${assistButton()}
        <button class="btn" data-action="restart">Restart Run</button>
        <button class="btn" data-action="quit">Quit to title</button>
      </div></div>`,
    (action) => {
      if (action === 'resume') resume();
      if (action === 'restart') startRun();
      if (action === 'quit') showTitle();
      if (action === 'assist') {
        cameraAssist = !cameraAssist;
        screen = 'playing';
        pause();
        document.querySelector<HTMLElement>('[data-action="assist"]')?.focus();
      }
    },
  );
}

function showResult(finished: Run): void {
  screen = 'result';
  keyboard.releasePointer();
  menu.show(
    `<div class="scrim"></div><div class="center panel" role="dialog" aria-label="Defeat"><h1>Bonked!</h1>
      <p>The rats are flexing over your nap spot.</p>
      <dl class="tally"><dt>Survived</dt><dd>${clock(finished.time)}</dd><dt>Bonked</dt><dd>${finished.kills}</dd><dt>Experience</dt><dd>${finished.xp}</dd></dl>
      <div class="stack">
        <button class="btn primary" data-action="restart">Try again</button>
        <button class="btn" data-action="quit">Back to title</button>
      </div></div>`,
    (action) => (action === 'restart' ? startRun() : showTitle()),
    { guardMs: 600 },
  );
}

/** Turns stick-space controls into world-space intent and moves the camera. */
function steer(index: number, c: Controls, dt: number): void {
  const view = views[index];
  view.yaw -= c.lookYaw;
  view.pitch = Math.min(1.25, Math.max(-0.05, view.pitch - c.lookPitch));
  manualLook[index] = c.lookYaw || c.lookPitch ? 1.1 : Math.max(0, manualLook[index] - dt);
  const forwardX = Math.sin(view.yaw);
  const forwardZ = Math.cos(view.yaw);
  const input = latched[index];
  input.moveX = forwardX * c.moveY - forwardZ * c.moveX;
  input.moveZ = forwardZ * c.moveY + forwardX * c.moveX;
  // Presses are latched until a simulation step consumes them.
  input.jump ||= c.jump;
  input.dodge ||= c.dodge;
  if (cameraAssist && manualLook[index] === 0 && c.moveX) {
    // Eases behind the direction of travel; walking toward the camera never flips it.
    view.yaw -= c.moveX * (c.moveY < -0.3 ? 0.4 : 1) * 1.35 * dt;
  }
}

function present(active: Run): void {
  for (const e of active.events) {
    switch (e.type) {
      case 'slash':
        renderer.effects.arc(e.x, e.y, e.z, e.angle, e.arc, e.reach, 0xffb347);
        break;
      case 'hit':
        renderer.effects.number(e.x, e.y, e.z, e.amount, e.crit);
        renderer.effects.burst(e.x, e.y, e.z, 4, 0xfff1a8, 4, 0.13);
        break;
      case 'kill':
        renderer.effects.burst(e.x, e.y + 0.7, e.z, 12, ENEMIES[e.enemy].color, 6, 0.24);
        break;
      case 'pickup':
        renderer.effects.burst(e.x, e.y, e.z, 3, 0x8ff0ff, 2.5, 0.09);
        break;
      case 'hurt':
        hud.hurt(e.player);
        renderer.addShake(e.player, 0.35);
        break;
      case 'dodge': {
        const p = active.players[e.player];
        renderer.effects.burst(p.x, p.y + 0.3, p.z, 8, 0xffffff, 3, 0.2);
        break;
      }
      case 'jump':
      case 'downed':
        break;
    }
  }
  active.events.length = 0;
}

function play(active: Run, controls: Controls, dt: number): void {
  if (controls.menu) {
    pause();
    return;
  }
  steer(0, controls, dt);
  accumulator = Math.min(accumulator + dt * speed, STEP * 6 * speed);
  while (accumulator >= STEP) {
    accumulator -= STEP;
    active.step(latched);
    for (const input of latched) input.jump = input.dodge = false;
  }
  present(active);
  if (active.phase === 'defeat') showResult(active);
}

document.addEventListener('pointerlockchange', () => {
  // Esc releases the mouse before the page sees the key, so treat that as pause.
  if (!document.pointerLockElement && screen === 'playing') pause();
});
window.addEventListener('blur', () => pause());
canvas.addEventListener('click', () => {
  if (screen === 'playing') keyboard.capture();
});

/** Text keeps its apparent size from a small window up to a large monitor. */
const scaleUi = () =>
  document.documentElement.style.setProperty('--ui-scale', String(Math.max(0.75, Math.min(2.2, innerHeight / 820, innerWidth / 900))));
window.addEventListener('resize', scaleUi);
scaleUi();

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const interval = now - last;
  last = now;
  const dt = Math.min(0.1, interval / 1000);
  const started = performance.now();
  const controls = keyboard.sample(dt);
  if (screen === 'playing' && run) play(run, controls, dt);
  else if (screen === 'paused' && controls.menu) resume();
  else menu.navigate(controls);
  if (run) {
    hud.update(run, dt);
    renderer.renderRun(run, views, screen === 'playing' ? accumulator / STEP : 1, screen === 'paused' ? 0 : dt);
  } else {
    renderer.renderShowcase(dt);
  }
  if (screen === 'playing') frames.record(interval, performance.now() - started);
}

/** Read-only diagnostics for browser checks and profiling. It cannot change a Run. */
const diagnostics = {
  snapshot: () => ({
    screen,
    runsStarted,
    resources: renderer.resources(),
    frames: frames.summary(),
    canvas: [canvas.width, canvas.height],
    views: views.map((v) => ({ ...v })),
    run: run && {
      seed: run.seed,
      phase: run.phase,
      time: run.time,
      xp: run.xp,
      kills: run.kills,
      enemies: run.enemies.length,
      gems: run.gems.length,
      players: run.players.map(({ x, y, z, hp, downed, grounded, dodgeTime, character }) => ({ x, y, z, hp, downed, grounded, dodgeTime, character })),
    },
  }),
};
export type Diagnostics = typeof diagnostics;
Object.assign(window, { openBonk: diagnostics });

showTitle();
requestAnimationFrame(frame);
