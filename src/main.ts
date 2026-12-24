import './ui/style.css';
import { FrameStats } from './frame-stats.ts';
import type { Controls } from './input/controls.ts';
import { Devices, KEYBOARD, merge, type Sampled } from './input/devices.ts';
import { KeyboardMouse } from './input/keyboard.ts';
import { PlayerSlots } from './input/slots.ts';
import { GameRenderer, PLAYER_COLORS, type ViewAngles } from './render/renderer.ts';
import { CHARACTERS, ENEMIES } from './sim/content.ts';
import { Run } from './sim/run.ts';
import { STEP, type CharacterId, type PlayerInput, type EnemyId, type HazardKind, type UpgradeId } from './sim/types.ts';
import { Hud } from './ui/hud.ts';
import { LevelUpLayer } from './ui/levelup.ts';
import { MenuLayer } from './ui/menu.ts';
import { characterScreen, lobbyScreen, pauseScreen, resultScreen, titleScreen, victoryScreen } from './ui/screens.ts';

type Screen = 'title' | 'character' | 'lobby' | 'playing' | 'levelup' | 'paused' | 'result';

const params = new URLSearchParams(location.search);
/** Reproducible layouts for testing: `?seed=7`. */
const fixedSeed = params.has('seed') ? Number(params.get('seed')) : undefined;
/** Fast-forward for regression runs: `?speed=8`. Not real-time evidence. */
const speed = Math.min(20, Math.max(1, Number(params.get('speed')) || 1));

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new GameRenderer(canvas);
const keyboard = new KeyboardMouse(canvas);
const devices = new Devices(keyboard, () => navigator.getGamepads?.() ?? []);
const overlay = document.querySelector<HTMLElement>('#overlay')!;
const menu = new MenuLayer(overlay);
const levelUp = new LevelUpLayer(overlay, chooseUpgrade);
const hud = new Hud(document.querySelector('#hud')!);
const frames = new FrameStats();

let screen: Screen = 'title';
let run: Run | undefined;
let slots = new PlayerSlots(1);
const CATS = Object.keys(CHARACTERS) as CharacterId[];
/** Last Character chosen for each slot. */
const picks: CharacterId[] = ['taiga', 'kobe'];
let views: ViewAngles[] = [];
let latched: PlayerInput[] = [];
let manualLook: number[] = [];
let cameraAssist = true;
let accumulator = 0;
let runsStarted = 0;

// --- Screens ----------------------------------------------------------------

function showTitle(focus?: string): void {
  screen = 'title';
  run = undefined;
  hud.clear();
  keyboard.releasePointer();
  renderer.setCharacters(CATS);
  menu.show(
    titleScreen(cameraAssist),
    (action) => {
      if (action === 'coop') return showLobby(new PlayerSlots(2));
      if (action === 'assist') {
        cameraAssist = !cameraAssist;
        return showTitle('assist');
      }
      showCharacters();
    },
    { focus },
  );
}

function showCharacters(): void {
  screen = 'character';
  menu.show(
    characterScreen(),
    (action) => {
      picks[0] = action.slice('pick:'.length) as CharacterId;
      slots = new PlayerSlots(1);
      slots.claim(KEYBOARD);
      startRun();
    },
    { focus: `pick:${picks[0]}` },
  );
}

// The highlighted cat poses next to the list, whether by mouse, keyboard or controller.
overlay.addEventListener('focusin', (e) => {
  const action = (e.target as HTMLElement).dataset.action ?? '';
  if (screen === 'character' && action.startsWith('pick:')) renderer.setCharacters([action.slice('pick:'.length) as CharacterId]);
});
overlay.addEventListener('pointerover', (e) => {
  if (screen === 'character') (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.focus();
});

function showLobby(next: PlayerSlots): void {
  screen = 'lobby';
  slots = next;
  renderer.setCharacters(picks, { rings: true, stage: 'above' });
  menu.show(
    lobbyScreen(slots, picks),
    (action) => {
      const [name, slot] = action.split(':');
      if (name === 'previous') changeCat(Number(slot), -1);
      else if (name === 'next') changeCat(Number(slot), 1);
      else if (name === 'start') startRun();
      else showTitle();
    },
    { focus: slots.full ? 'start' : 'quit' },
  );
}

function changeCat(slot: number, by: number): void {
  picks[slot] = CATS[(CATS.indexOf(picks[slot]) + by + CATS.length) % CATS.length];
  showLobby(slots);
}

/** Every device joins, leaves and starts for itself; the mouse can press the buttons. */
function updateLobby(sampled: Sampled): void {
  for (const [device, c] of sampled) {
    const slot = slots.slotOf(device);
    if (c.back || c.menu) {
      if (slot < 0) return showTitle();
      slots.release(slot);
      showLobby(slots);
    } else if (c.confirm) {
      if (slot >= 0 && slots.full) return startRun();
      if (slots.claim(device) >= 0) showLobby(slots);
    } else if (slot >= 0 && c.navX) {
      changeCat(slot, c.navX);
    }
  }
  if (slots.dropMissing(sampled)) showLobby(slots);
}

function startRun(): void {
  runsStarted++;
  run = new Run({
    seed: fixedSeed ?? (Math.random() * 2 ** 31) | 0,
    players: slots.owners.map((_, i) => ({ character: picks[i] })),
  });
  views = run.players.map(() => ({ yaw: Math.PI, pitch: 0.38 }));
  latched = run.players.map(() => ({ moveX: 0, moveZ: 0, jump: false, dodge: false }));
  manualLook = run.players.map(() => 0);
  accumulator = 0;
  renderer.setCharacters(run.players.map((p) => p.character), { rings: run.players.length > 1 });
  hud.build(run);
  frames.reset();
  resume();
}

function resume(): void {
  if (run?.phase === 'levelup') return showLevelUp(run);
  screen = 'playing';
  menu.close();
  keyboard.release();
  captureMouse();
}

function captureMouse(): void {
  if (screen === 'playing' && slots.slotOf(KEYBOARD) >= 0) keyboard.capture();
}

function pause(focus?: string): void {
  if (screen !== 'playing' && screen !== 'levelup' && screen !== 'paused') return;
  screen = 'paused';
  keyboard.releasePointer();
  menu.show(
    pauseScreen(slots, cameraAssist),
    (action) => {
      if (action === 'resume') resume();
      if (action === 'restart') startRun();
      if (action === 'quit') showTitle();
      if (action === 'assist') {
        cameraAssist = !cameraAssist;
        pause('assist');
      }
    },
    { focus },
  );
}

/** Lets a device without a player take over a slot whose controller was lost. */
function claimLostSlots(sampled: Sampled): boolean {
  if (slots.full) return false;
  for (const [device, c] of sampled) if (c.confirm && slots.claim(device) >= 0) return true;
  return false;
}

function updatePause(sampled: Sampled): void {
  if (slots.dropMissing(sampled) || claimLostSlots(sampled)) return pause();
  slots.followActiveDevice(sampled);
  // The keyboard always works the menu, even when both players use controllers.
  const controls = merge([slots.owned(sampled), sampled.get(KEYBOARD)!]);
  if (controls.menu || controls.back) resume();
  else menu.navigate(controls);
}

function showLevelUp(active: Run): void {
  screen = 'levelup';
  keyboard.releasePointer();
  levelUp.open(active, slots);
}

function chooseUpgrade(player: number, index: number): void {
  if (screen !== 'levelup' || !run) return;
  const { level } = run;
  if (!run.choose(player, index)) return;
  if (run.phase === 'active') {
    screen = 'playing';
    menu.close();
    captureMouse();
  } else if (run.level > level) {
    showLevelUp(run);
  } else {
    levelUp.refresh();
  }
}

function updateLevelUp(active: Run, sampled: Sampled): void {
  if (slots.dropMissing(sampled)) return pause();
  if (claimLostSlots(sampled)) return levelUp.refresh();
  slots.followActiveDevice(sampled);
  if (slots.owned(sampled).menu || sampled.get(KEYBOARD)!.menu) return pause();
  const alone = active.players.length === 1;
  const controls = active.players.map((_, i) => (alone ? merge(sampled.values()) : slots.controls(i, sampled)));
  const { level } = active;
  controls.forEach((c, i) => {
    // Each press answers the offer the player was looking at, never the next one.
    if (active.level === level) levelUp.navigate(i, c);
  });
}

function showResult(finished: Run): void {
  screen = 'result';
  keyboard.releasePointer();
  menu.show(resultScreen(finished), (action) => (action === 'restart' ? startRun() : showTitle()), { guardMs: 600 });
}

function showVictory(finished: Run): void {
  screen = 'result';
  keyboard.releasePointer();
  menu.show(
    victoryScreen(finished),
    (action) => {
      if (action === 'restart') return startRun();
      if (action === 'quit') return showTitle();
      finished.continueEndless();
      resume();
    },
    { guardMs: 1200 },
  );
}

// --- Play -------------------------------------------------------------------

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

const BLAST_COLORS: Partial<Record<UpgradeId, number>> = { slam: 0xffd9a0, springs: 0xffd9a0, meteors: 0x6a8bff, hairball: 0xb4e04a };

const BURST_COLORS: Record<HazardKind, number> = { spore: 0xc46bf0, stomp: 0xb98a56, dust: 0xa39db0 };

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
        if (e.enemy === 'vacuum') {
          for (const color of [0xe8433a, 0xffd23e, 0xc9b48a]) renderer.effects.burst(e.x, e.y + 2, e.z, 70, color, 16, 0.5);
          active.players.forEach((p) => renderer.addShake(p.id, 0.5));
        } else renderer.effects.burst(e.x, e.y + 0.7, e.z, e.enemy === 'bear' ? 30 : 12, ENEMIES[e.enemy].color, 6, 0.24);
        break;
      case 'wave':
        hud.warn(e.what);
        if (e.what === 'boss-soon' || e.what === 'boss') active.players.forEach((p) => renderer.addShake(p.id, 0.4));
        break;
      case 'burst':
        renderer.effects.arc(e.x, e.y + 0.3, e.z, 0, Math.PI * 2, e.reach, BURST_COLORS[e.kind], 0.35, 0.5);
        renderer.effects.burst(e.x, e.y + 0.3, e.z, e.kind === 'stomp' ? 22 : 10, BURST_COLORS[e.kind], 7, 0.28);
        for (const p of active.players) if (Math.hypot(p.x - e.x, p.z - e.z) < 12) renderer.addShake(p.id, 0.1);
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
      case 'revived': {
        const p = active.players[e.player];
        renderer.effects.burst(p.x, p.y + 0.6, p.z, 24, PLAYER_COLORS[e.player], 7, 0.24);
        break;
      }
      case 'blast':
        renderer.effects.arc(e.x, e.y, e.z, 0, Math.PI * 2, e.reach, BLAST_COLORS[e.source] ?? 0xff9bd0, 0.4, 0.35);
        if (e.source === 'slam' || e.source === 'springs') {
          renderer.effects.burst(e.x, e.y, e.z, 12, 0xb98a56, 6, 0.26);
          renderer.addShake(e.player, 0.12);
        } else if (e.source === 'meteors' || e.source === 'hairball') {
          renderer.effects.burst(e.x, e.y, e.z, 8, BLAST_COLORS[e.source]!, 7, 0.24);
        }
        break;
      case 'evolved': {
        const p = active.players[e.player];
        renderer.effects.burst(p.x, p.y + 1, p.z, 60, 0xffcf3f, 12, 0.3);
        renderer.effects.arc(p.x, p.y + 0.5, p.z, 0, Math.PI * 2, 9, 0xffcf3f, 0.7, 0.4);
        hud.evolved(e.player, e.id);
        break;
      }
      case 'discovery':
        hud.announce(e.what);
        renderer.effects.burst(e.x, e.y + 1, e.z, 34, e.what === 'gong' ? 0xff6a5a : 0xffcf3f, 9, 0.24);
        if (e.what === 'gong') {
          renderer.effects.arc(e.x, e.y + 0.6, e.z, 0, Math.PI * 2, 12, 0xff6a5a, 0.6, 0.35);
          renderer.addShake(e.player, 0.3);
        }
        break;
      case 'reward':
        hud.reward(e.player, e.id, e.level);
        break;
      case 'levelup':
        for (const p of active.players) renderer.effects.burst(p.x, p.y + 1, p.z, 26, 0xffcf3f, 8, 0.2);
        break;
      case 'jump':
      case 'downed':
        break;
    }
  }
  active.events.length = 0;
}

function play(active: Run, sampled: Sampled, dt: number): void {
  if (slots.dropMissing(sampled)) return pause();
  slots.followActiveDevice(sampled);
  claimLostSlots(sampled);
  if (slots.owned(sampled).menu || sampled.get(KEYBOARD)!.menu) return pause();
  active.players.forEach((_, i) => steer(i, slots.controls(i, sampled), dt));
  accumulator = Math.min(accumulator + dt * speed, STEP * 6 * speed);
  while (accumulator >= STEP && active.phase === 'active') {
    accumulator -= STEP;
    active.step(latched);
    for (const input of latched) input.jump = input.dodge = false;
  }
  present(active);
  if (active.phase === 'defeat') showResult(active);
  if (active.phase === 'victory') showVictory(active);
  if (active.phase === 'levelup') showLevelUp(active);
}

document.addEventListener('pointerlockchange', () => {
  // Esc releases the mouse before the page sees the key, so treat that as pause.
  if (!document.pointerLockElement && screen === 'playing') pause();
});
window.addEventListener('blur', () => pause());
window.addEventListener('gamepaddisconnected', (e) => devices.disconnected(e.gamepad.index));
canvas.addEventListener('click', captureMouse);

/** Text keeps its apparent size from a small window up to a large monitor. */
const scaleUi = () => {
  const scale = Math.max(0.75, Math.min(2.2, innerHeight / 820, innerWidth / 900));
  document.documentElement.style.setProperty('--ui-scale', String(scale));
};
window.addEventListener('resize', scaleUi);
scaleUi();

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const interval = now - last;
  last = now;
  const dt = Math.min(0.1, interval / 1000);
  const started = performance.now();
  const sampled = devices.sample(dt);
  if (screen === 'playing' && run) play(run, sampled, dt);
  else if (screen === 'levelup' && run) updateLevelUp(run, sampled);
  else if (screen === 'paused') updatePause(sampled);
  else if (screen === 'lobby') updateLobby(sampled);
  else {
    const controls = merge(sampled.values());
    if (screen === 'character' && (controls.back || controls.menu)) showTitle('solo');
    else menu.navigate(controls);
  }
  if (run) {
    hud.update(run, views, dt);
    renderer.renderRun(run, views, screen === 'playing' ? accumulator / STEP : 1, screen === 'paused' || screen === 'levelup' ? 0 : dt);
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
    slots: [...slots.owners],
    resources: renderer.resources(),
    frames: frames.summary(),
    canvas: [canvas.width, canvas.height],
    views: views.map((v) => ({ ...v })),
    run: run && {
      seed: run.seed,
      phase: run.phase,
      time: run.time,
      xp: run.xp,
      level: run.level,
      offers: run.offers.map((o) => ({ picked: o.picked, options: o.options.map((c) => ({ ...c })) })),
      kills: run.kills,
      endless: run.endless,
      bossesBeaten: run.waves.bossesBeaten,
      boss: run.boss && { x: run.boss.x, z: run.boss.z, hp: run.boss.hp, maxHp: run.boss.maxHp, act: run.boss.act, next: run.boss.next },
      enemies: run.enemies.length,
      crowd: run.enemies.reduce<Partial<Record<EnemyId, number>>>((all, e) => ({ ...all, [e.type]: (all[e.type] ?? 0) + 1 }), {}),
      hazards: run.hazards.map(({ kind, x, z, radius, age, total }) => ({ kind, x, z, radius, left: total - age })),
      gems: run.gems.length,
      shots: run.shots.length,
      discoveries: run.discoveries.list.map(({ id, kind, x, z, golden, progress, pack, done }) => ({ id, kind, x, z, golden, progress, pack, done })),
      players: run.players.map((p) => ({
        x: p.x,
        y: p.y,
        z: p.z,
        hp: p.hp,
        downed: p.downed,
        revival: p.revival,
        grounded: p.grounded,
        dodgeTime: p.dodgeTime,
        character: p.character,
        weapons: p.weapons.map(({ id, level, evolution }) => ({ id, level, evolution })),
        passives: { ...p.passives },
      })),
    },
  }),
};
export type Diagnostics = typeof diagnostics;
Object.assign(window, { openBonk: diagnostics });

showTitle();
requestAnimationFrame(frame);
