import './ui/style.css';
import { FrameStats } from './frame-stats.ts';
import { PlayInput, type Controls } from './input/controls.ts';
import { Devices, KEYBOARD, merge, TOUCH, type Sampled } from './input/devices.ts';
import { KeyboardMouse } from './input/keyboard.ts';
import { PlayerSlots } from './input/slots.ts';
import { TouchDevice } from './input/touch.ts';
import { Nearby, takeInvite } from './nearby/nearby.ts';
import { HostRun, type SharedRun } from './nearby/shared-run.ts';
import { GameRenderer, PLAYER_COLORS, type ViewAngles } from './render/renderer.ts';
import { AutoQuality, DETAILS } from './render/quality.ts';
import { CHARACTERS, ENEMIES } from './sim/content.ts';
import { freshSave, paySharedRun, SaveFile, type Loadout } from './save.ts';
import { Run } from './sim/run.ts';
import { STEP, type CharacterId, type EnemyId, type HazardKind, type ModifierId, type UpgradeId, type WeaponId } from './sim/types.ts';
import { Hud } from './ui/hud.ts';
import { LevelUpLayer } from './ui/levelup.ts';
import { clock, MenuLayer } from './ui/menu.ts';
import { challengesScreen, changeSetting, settingsScreen, unlocksScreen } from './ui/home-screens.ts';
import { sharedChoices, sharedPauseScreen } from './ui/nearby-screens.ts';
import { ReportPanel } from './ui/report.ts';
import { characterScreen, loadoutRows, lobbyScreen, pauseScreen, resultScreen, titleScreen, victoryScreen, type LoadoutRow, type Payment } from './ui/screens.ts';
import { TouchControls } from './ui/touch-controls.ts';
import { HATS, rewardFor, UNLOCKS, type HatId } from './unlocks.ts';

type Screen = 'title' | 'settings' | 'challenges' | 'unlocks' | 'character' | 'lobby' | 'nearby' | 'playing' | 'levelup' | 'paused' | 'result';

declare const __COMMIT__: string;

const params = new URLSearchParams(location.search);
/** Reproducible layouts for testing: `?seed=7`. */
const fixedSeed = params.has('seed') ? Number(params.get('seed')) : undefined;
/** Fast-forward for regression runs: `?speed=8`. Not real-time evidence. */
const speed = Math.min(20, Math.max(1, Number(params.get('speed')) || 1));

const canvas = document.querySelector<HTMLCanvasElement>('#game')!;
const renderer = new GameRenderer(canvas);
const keyboard = new KeyboardMouse(canvas);
const touch = new TouchDevice(part => {
  if (slots.owners[0] === TOUCH && latched[0]) latched[0][part] = false;
});
const touchControls = new TouchControls(canvas, document.querySelector('#touch')!, touch);
const devices = new Devices(keyboard, () => navigator.getGamepads?.() ?? [], touch);
const overlay = document.querySelector<HTMLElement>('#overlay')!;
const menu = new MenuLayer(overlay);
const levelUp = new LevelUpLayer(overlay, chooseUpgrade);
const hud = new Hud(document.querySelector('#hud')!);
const frames = new FrameStats();
const autoQuality = new AutoQuality();
/** Frame figures for devices without a console: `?report`. */
const report = params.has('report') ? new ReportPanel(writeReport) : undefined;
const save = new SaveFile(() => localStorage, freshSave(matchMedia('(prefers-reduced-motion: reduce)').matches));

/** The Challenges this page shows. Another tab may save others, but never changes a Run about to start here. */
let challenges = save.data.modifiers;
const shown = () => ({ ...save.data, modifiers: challenges });

let screen: Screen = 'title';
let run: Run | undefined;
let slots = new PlayerSlots(1);
const CATS = Object.keys(CHARACTERS) as CharacterId[];
/** Which part of the Loadout each player's own device is changing in the lobby. */
const rows: LoadoutRow[] = ['cat', 'cat'];
/** What the back button does in the open menu. */
let goBack: () => void = () => {};
/** The players of the Run that play on this device. Slots, views and inputs follow this order. */
let seats: number[] = [0];
let views: ViewAngles[] = [];
let latched: PlayInput[] = [];
let manualLook: number[] = [];
let accumulator = 0;
let runsStarted = 0;
/** Sardines already paid for the current Run. */
let paid = 0;
/** Which shared Run this is, if it is one. */
let sharedId: number | undefined;

/** Every screen starts without input left over from the one before. */
function enter(next: Screen): void {
  screen = next;
  touch.listen(next === 'playing' && slots.owners.length === 1);
  for (const input of latched) input.clearPresses();
  if (next === 'playing') {
    // A mouse or touch choice can resume play between keyboard samples.
    keyboard.clearPresses();
    frames.interrupt();
  }
  report?.offer(next === 'paused' || next === 'result' || next === 'nearby');
}

// --- Screens ----------------------------------------------------------------

function showTitle(focus?: string): void {
  payRun();
  enter('title');
  goBack = () => {};
  run = undefined;
  hud.clear();
  keyboard.releasePointer();
  renderer.setCharacters(CATS);
  menu.show(
    titleScreen(shown(), save.problem),
    (action) => {
      if (action === 'coop') showLobby(new PlayerSlots(2));
      else if (action === 'nearby') showNearby();
      else if (action === 'challenges') showChallenges();
      else if (action === 'unlocks') showUnlocks();
      else if (action === 'settings') showSettings(() => showTitle('settings'));
      else showCharacters();
    },
    { focus },
  );
}

/** Opens from the title or from a paused Run, and returns there. */
function showSettings(done: () => void, focus?: string): void {
  if (!run) enter('settings');
  goBack = done;
  menu.show(
    settingsScreen(save.data.settings),
    (action) => {
      if (action === 'back') return done();
      save.update(({ settings }) => changeSetting(settings, action));
      applySettings();
      showSettings(done, action);
    },
    { focus },
  );
}

function applySettings(): void {
  renderer.effects.reduced = save.data.settings.calmEffects;
  renderer.detail = DETAILS[detailLevel()];
  scaleUi();
}

/** 0 is full detail. */
function detailLevel(): number {
  const { quality } = save.data.settings;
  return quality === 'auto' ? autoQuality.level : quality === 'high' ? 0 : DETAILS.length - 1;
}

function toggleChallenge(id: ModifierId): void {
  const next = challenges.includes(id) ? challenges.filter((m) => m !== id) : [...challenges, id];
  challenges = next;
  save.update((data) => (data.modifiers = [...next]));
}

function showChallenges(focus?: string): void {
  enter('challenges');
  goBack = () => showTitle('challenges');
  menu.show(
    challengesScreen(challenges),
    (action) => {
      if (action === 'back') return goBack();
      toggleChallenge(action as ModifierId);
      showChallenges(action);
    },
    { focus },
  );
}

function showUnlocks(focus?: string): void {
  enter('unlocks');
  goBack = () => showTitle('unlocks');
  menu.show(
    unlocksScreen(save.data),
    (action) => {
      if (action === 'back') return goBack();
      const { id, price } = UNLOCKS.find((u) => u.id === action)!;
      save.update((data) => {
        if (data.unlocks.includes(id) || data.sardines < price) return;
        data.sardines -= price;
        data.unlocks.push(id);
      });
      showUnlocks(action);
    },
    { focus },
  );
}

/** Pays what the current Run earned since the last time. Safe to call at any moment. */
function payRun(): void {
  if (!run) return;
  const { total } = rewardFor(run);
  const due = total - paid;
  if (due <= 0) return;
  paid = total;
  const id = sharedId;
  save.update((data) => {
    if (id === undefined) data.sardines += due;
    else paySharedRun(data, id, total);
  });
}

function settle(finished: Run): Payment {
  payRun();
  const { sardines, unlocks } = save.data;
  return { reward: rewardFor(finished), sardines, affordable: UNLOCKS.some((u) => !unlocks.includes(u.id) && u.price <= sardines) };
}

/** Steps through the cats, or through what has been unlocked for them. */
function changeLoadout(slot: number, row: LoadoutRow, by: number): void {
  save.update(({ loadouts, unlocks }) => {
    const mine = loadouts[slot];
    const step = <T>(all: T[], now: T) => all[(all.indexOf(now) + by + all.length) % all.length];
    const owned = UNLOCKS.filter((u) => unlocks.includes(u.id));
    if (row === 'cat') mine.cat = step(CATS, mine.cat);
    else if (row === 'item') mine.item = step<WeaponId | null>([null, ...owned.flatMap((u) => u.item ?? [])], mine.item);
    else mine.hat = step<HatId | null>([null, ...owned.flatMap((u) => u.hat ?? [])], mine.hat);
  });
}

function showCharacters(focus = `pick:${save.data.loadouts[0].cat}`): void {
  enter('character');
  goBack = () => showTitle('solo');
  menu.show(
    characterScreen(shown()),
    (action) => {
      const [name, value, row] = action.split(':');
      if (name === 'back') return goBack();
      if (name === 'next') {
        changeLoadout(0, row as LoadoutRow, 1);
        poseCat(posing);
        return showCharacters(action);
      }
      save.update(({ loadouts }) => (loadouts[0].cat = value as CharacterId));
      slots = new PlayerSlots(1);
      claimAlone();
      startRun();
    },
    { focus },
  );
}

/** Whether the last thing pressed was the screen, rather than a mouse or a key. */
let touching = false;
window.addEventListener('pointerdown', (e) => (touching = e.pointerType !== 'mouse'), { capture: true });
window.addEventListener('keydown', () => (touching = false), { capture: true });

/** Gives a solo Run without a device to whatever was just used. */
function claimAlone(): void {
  if (slots.owners.length === 1) slots.claim(touching ? TOUCH : KEYBOARD);
}

let posing: CharacterId = 'taiga';
function poseCat(cat: CharacterId): void {
  posing = cat;
  renderer.setCharacters([cat], { hats: [save.data.loadouts[0].hat] });
}

// The highlighted cat poses next to the list, whether by mouse, keyboard or controller.
overlay.addEventListener('focusin', (e) => {
  const [name, value] = ((e.target as HTMLElement).dataset.action ?? '').split(':');
  if (screen === 'character' && name === 'pick') poseCat(value as CharacterId);
  // The cats model the hats while someone is shopping.
  if (screen === 'unlocks') renderer.setCharacters(CATS, { hats: CATS.map(() => (name === 'hat' && value in HATS ? (value as HatId) : null)) });
});
overlay.addEventListener('pointerover', (e) => {
  if (screen === 'character' || screen === 'unlocks') (e.target as HTMLElement).closest<HTMLElement>('[data-action]')?.focus();
});

/** The cats of both seats stand above the menu. */
function poseSeats(loadouts: Loadout[]): void {
  renderer.setCharacters(
    loadouts.map((l) => l.cat),
    { rings: true, stage: 'above', hats: loadouts.map((l) => l.hat) },
  );
}

const nearby = new Nearby({
  build: __COMMIT__,
  menu,
  overlay,
  save: () => save.data,
  challenges: () => challenges,
  changeLoadout: (row, by) => changeLoadout(0, row, by),
  toggleChallenge,
  pose: poseSeats,
  seed: newSeed,
  play: playShared,
  exit: () => showTitle('nearby'),
});

/** Opens Nearby Co-op, or joins right away when the page was opened from an invite. */
function showNearby(invite?: string): void {
  enter('nearby');
  goBack = () => nearby.back();
  if (invite) nearby.openInvite(invite);
  else nearby.open();
}

function showLobby(next: PlayerSlots): void {
  enter('lobby');
  slots = next;
  poseSeats(save.data.loadouts);
  menu.show(
    lobbyScreen(slots, shown(), rows),
    (action) => {
      const [name, slot, row] = action.split(':');
      if (name === 'previous' || name === 'next') changeInLobby(Number(slot), row as LoadoutRow, name === 'next' ? 1 : -1);
      else if (name === 'start') startRun();
      else showTitle();
    },
    { focus: slots.full ? 'start' : 'quit' },
  );
}

function changeInLobby(slot: number, row: LoadoutRow, by: number): void {
  changeLoadout(slot, row, by);
  rows[slot] = row;
  showLobby(slots);
}

/** Every device joins, leaves and starts for itself; the mouse can press the buttons. */
function updateLobby(sampled: Sampled): void {
  for (const [device, c] of sampled) {
    const slot = slots.slotOf(device);
    if (c.back || c.menu) {
      if (slot < 0 || (c.menu && device === KEYBOARD)) return showTitle();
      slots.release(slot);
      showLobby(slots);
    } else if (c.confirm) {
      if (slot >= 0 && slots.full) return startRun();
      if (slots.claim(device) >= 0) showLobby(slots);
    } else if (slot >= 0 && c.navX) {
      changeInLobby(slot, rows[slot], c.navX);
    } else if (slot >= 0 && c.navY) {
      const all = loadoutRows(save.data.unlocks);
      rows[slot] = all[Math.min(all.length - 1, Math.max(0, all.indexOf(rows[slot]) + c.navY))];
      showLobby(slots);
    }
  }
  if (slots.dropMissing(sampled)) showLobby(slots);
}

function newSeed(): number {
  return fixedSeed ?? (Math.random() * 2 ** 31) | 0;
}

function startRun(): void {
  const { loadouts } = save.data;
  const chosen = slots.owners.map((_, i) => loadouts[i]);
  const players = chosen.map(({ cat, item }) => ({ character: cat, item }));
  begin(new Run({ seed: newSeed(), players, modifiers: challenges }), chosen, [...slots.owners.keys()]);
}

/** This device shows and plays one of the two cats. */
function playShared(shared: SharedRun): void {
  slots = new PlayerSlots(1);
  claimAlone();
  followed = 'playing';
  adjusting = false;
  begin(shared.run, shared.plan.loadouts, [shared.seat], shared.plan.id);
  if (document.hidden) pause();
}

function begin(next: Run, chosen: readonly Loadout[], here: number[], id?: number): void {
  payRun();
  paid = 0;
  sharedId = id;
  runsStarted++;
  run = next;
  seats = here;
  views = seats.map(() => ({ yaw: Math.PI, pitch: 0.38 }));
  latched = seats.map(() => new PlayInput());
  manualLook = seats.map(() => 0);
  accumulator = 0;
  renderer.setCharacters(
    chosen.map((l) => l.cat),
    { rings: run.players.length > 1, hats: chosen.map((l) => l.hat) },
  );
  hud.build(run, seats);
  frames.reset();
  autoQuality.newRun();
  resume();
}

function resume(): void {
  if (run?.phase === 'levelup') return showLevelUp(run);
  enter('playing');
  menu.close();
  keyboard.release();
  captureMouse();
}

function captureMouse(): void {
  if (screen === 'playing' && slots.slotOf(KEYBOARD) >= 0) keyboard.capture();
}

function pause(focus?: string): void {
  if (!run) return;
  // The Host may go on from the victory at any moment, but not without this player.
  if (screen === 'result' && nearby.run && run.canContinue) return nearby.run.interrupt();
  if (screen !== 'playing' && screen !== 'levelup' && screen !== 'paused') return;
  if (nearby.run) {
    nearby.run.interrupt();
    return followShared(nearby.run);
  }
  enter('paused');
  goBack = resume;
  keyboard.releasePointer();
  menu.show(
    pauseScreen(slots, run),
    (action) => {
      if (action === 'resume' || action === 'restart') claimAlone();
      if (action === 'resume') resume();
      if (action === 'restart') startRun();
      if (action === 'quit') showTitle();
      if (action === 'settings') showSettings(() => pause('settings'));
    },
    { focus },
  );
}

/** What the shared Run last asked this device to show. */
let followed = '';
/** The settings are open on top of the shared pause. */
let adjusting = false;

/** Either device can change what both show, so the screen follows the shared Run and not the other way around. */
function followShared(shared: SharedRun): void {
  const { run: active, seat, finished } = shared;
  if (nearby.mending) {
    if (followed === 'mending') return;
    followed = 'mending';
    adjusting = false;
    enter('paused');
    // Leaving would give up the Run, so that takes the button.
    goBack = () => {};
    keyboard.releasePointer();
    return nearby.showMending();
  }
  // Whoever is still reading the result leaves in their own time.
  const over = shared.over || !nearby.connected;
  if (over && !finished) return leaveShared();
  if (shared.silent(performance.now())) shared.interrupt();
  let next = active.phase === 'active' ? 'playing' : `${active.phase} ${active.level} ${over}`;
  if (shared.paused && !finished) next = `paused ${shared.ready} ${nearby.quiet}`;
  if (shared.paused && adjusting) return;
  adjusting = false;
  if (next !== followed) {
    const mended = followed === 'mending';
    followed = next;
    if (finished) showSharedResult(shared);
    else if (shared.paused) showSharedPause(shared, mended || screen !== 'paused');
    else resume();
    picks = active.offers.map((o) => o.picked);
  }
  if (screen !== 'levelup' || shared.paused) return;
  const now = active.offers.map((o) => o.picked);
  if (now[seat] !== picks[seat]) levelUp.refresh();
  else if (now[1 - seat] !== picks[1 - seat]) levelUp.partnerChose();
  picks = now;
}
let picks: number[] = [];

function leaveShared(): void {
  payRun();
  run = undefined;
  hud.clear();
  keyboard.releasePointer();
  enter('nearby');
  goBack = () => nearby.back();
  nearby.leaveRun();
}

function showSharedPause(shared: SharedRun, fresh = false): void {
  const focus = fresh ? 'ready' : (document.activeElement as HTMLElement | null)?.dataset.action;
  enter('paused');
  keyboard.releasePointer();
  const answer = () => {
    claimAlone();
    shared.setReady(!shared.ready[shared.seat]);
  };
  goBack = answer;
  menu.show(
    sharedPauseScreen(shared, nearby.quiet, !slots.full),
    (action) => {
      if (action === 'ready') answer();
      if (action === 'quit') shared.quit();
      if (action === 'repair') nearby.repair();
      if (action === 'settings') {
        // Nobody is ready while they are reading something else.
        if (shared.ready[shared.seat]) shared.setReady(false);
        adjusting = true;
        showSettings(() => {
          adjusting = false;
          showSharedPause(shared);
        });
      }
    },
    // The partner may pause in the middle of a jump.
    { focus, guardMs: fresh ? 450 : 0 },
  );
}

function showSharedResult(shared: SharedRun): void {
  const { run: finished } = shared;
  const won = finished.phase === 'victory';
  const fresh = screen !== 'result';
  enter('result');
  goBack = () => {};
  keyboard.releasePointer();
  menu.show(
    (won ? victoryScreen : resultScreen)(finished, settle(finished), sharedChoices(finished, shared instanceof HostRun, shared.over || !nearby.connected)),
    (action) => {
      if (action === 'endless' && shared instanceof HostRun) shared.continueEndless();
      if (action === 'lobby') leaveShared();
    },
    { guardMs: fresh ? (won ? 1200 : 600) : 0 },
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
  if (controls.menu || controls.back) goBack();
  else {
    const loot = overlay.querySelector<HTMLElement>('.loot-list');
    if (loot && controls.navX) loot.scrollBy(0, controls.navX * loot.clientHeight * 0.8);
    else menu.navigate(controls);
  }
}

function showLevelUp(active: Run): void {
  enter('levelup');
  keyboard.releasePointer();
  levelUp.open(active, slots, seats);
}

function chooseUpgrade(player: number, index: number): void {
  if (screen !== 'levelup' || !run) return;
  if (nearby.run) return void nearby.run.choose(index);
  const { level } = run;
  if (!run.choose(player, index)) return;
  if (run.phase === 'active') {
    enter('playing');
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
  const alone = seats.length === 1;
  const controls = seats.map((_, i) => (alone ? merge(sampled.values()) : slots.controls(i, sampled)));
  const { level } = active;
  controls.forEach((c, i) => {
    // Each press answers the offer the player was looking at, never the next one.
    if (active.level === level) levelUp.navigate(seats[i], c);
  });
}

function showResult(finished: Run): void {
  enter('result');
  goBack = () => {};
  keyboard.releasePointer();
  menu.show(resultScreen(finished, settle(finished)), (action) => (action === 'restart' ? startRun() : showTitle()), { guardMs: 600 });
}

function showVictory(finished: Run): void {
  enter('result');
  goBack = () => {};
  keyboard.releasePointer();
  menu.show(
    victoryScreen(finished, settle(finished)),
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
  const { cameraAssist, cameraSpeed, invertY } = save.data.settings;
  const view = views[index];
  view.yaw -= c.lookYaw * cameraSpeed;
  view.pitch = Math.min(1.25, Math.max(-0.05, view.pitch - c.lookPitch * cameraSpeed * (invertY ? -1 : 1)));
  manualLook[index] = c.lookYaw || c.lookPitch ? 1.1 : Math.max(0, manualLook[index] - dt);
  const forwardX = Math.sin(view.yaw);
  const forwardZ = Math.cos(view.yaw);
  const input = latched[index];
  input.moveX = forwardX * c.moveY - forwardZ * c.moveX;
  input.moveZ = forwardZ * c.moveY + forwardX * c.moveX;
  input.latch(slots.owners[index], c);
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
        hud.reward(e.player, e.item, e.stacks);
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

/** What the partner on the other device wants from the next step. */
const partner = new PlayInput();
/** The Chest offer that a Guest has on screen. A price that arrives together with a press was never agreed to. */
let quote: { chest: { id: number }; price: number } | undefined;

function play(active: Run, sampled: Sampled, dt: number, now: number): void {
  if (slots.dropMissing(sampled)) return pause();
  slots.followActiveDevice(sampled);
  claimLostSlots(sampled);
  if (slots.owned(sampled).menu || sampled.get(KEYBOARD)!.menu) return pause();
  seats.forEach((_, i) => steer(i, slots.controls(i, sampled), dt));
  const shared = nearby.run;
  if (shared && !(shared instanceof HostRun)) {
    // The Host takes the steps. This device only says what its player wants.
    const [mine] = latched;
    if (mine.buy && quote) shared.buy(quote);
    shared.tick(now, mine);
    mine.clearPresses();
    present(active);
    const offer = active.discoveries.offer(active.players[shared.seat]);
    quote = offer && { chest: { id: offer.chest.id }, price: offer.price };
    return;
  }
  const inputs = shared ? [latched[0], partner] : latched;
  accumulator = Math.min(accumulator + dt * speed, STEP * 6 * speed);
  while (accumulator >= STEP && active.phase === 'active') {
    accumulator -= STEP;
    shared?.prepare(partner, now);
    active.step(inputs);
    for (const input of latched) input.clearPresses();
  }
  shared?.collect(active.events);
  present(active);
  if (shared) return;
  if (active.phase === 'defeat') showResult(active);
  if (active.phase === 'victory') showVictory(active);
  if (active.phase === 'levelup') showLevelUp(active);
}

document.addEventListener('pointerlockchange', () => {
  // Esc releases the mouse before the page sees the key, so treat that as pause.
  if (!document.pointerLockElement && screen === 'playing') pause();
});
window.addEventListener('blur', () => pause());
// Phones switch apps and lock without always telling the window.
document.addEventListener('visibilitychange', () => document.hidden && pause());
// Closing the page in the middle of a Run does not cost its Sardines.
window.addEventListener('pagehide', payRun);
window.addEventListener('gamepaddisconnected', (e) => devices.disconnected(e.gamepad.index));
canvas.addEventListener('click', captureMouse);

const rotate = document.querySelector<HTMLElement>('#rotate')!;
const upright = matchMedia('(orientation: portrait)');
const coarse = matchMedia('(pointer: coarse)');
/** Phones play in landscape. Turning one upright covers everything, and the Run waits behind it. */
function mustRotate(): boolean {
  const gate = upright.matches && (coarse.matches || slots.owners[0] === TOUCH);
  const covered = !rotate.hidden;
  if (gate && !covered) pause();
  rotate.hidden = !gate;
  // What the first frame after turning back brings was still pressed behind the gate.
  return gate || covered;
}

/** Text keeps its apparent size from a small window up to a large monitor. */
const scaleUi = () => {
  const scale = Math.max(0.75, Math.min(2.2, innerHeight / 820, innerWidth / 900)) * (save.data.settings.largeText ? 1.2 : 1);
  document.documentElement.style.setProperty('--ui-scale', String(scale));
};
window.addEventListener('resize', scaleUi);
applySettings();

let last = performance.now();
function frame(now: number): void {
  requestAnimationFrame(frame);
  const interval = now - last;
  last = now;
  const dt = Math.min(0.1, interval / 1000);
  const started = performance.now();
  const sampled = devices.sample(dt);
  if (nearby.run) followShared(nearby.run);
  // Behind the orientation gate no device can press anything.
  if (mustRotate()) {
    touch.clear();
    if (nearby.run && !nearby.run.paused) pause();
  } else if (screen === 'playing' && run) play(run, sampled, dt, now);
  else if (screen === 'levelup' && run) updateLevelUp(run, sampled);
  else if (screen === 'paused') updatePause(sampled);
  else if (screen === 'lobby') updateLobby(sampled);
  else {
    const controls = merge(sampled.values());
    if (controls.back || controls.menu) goBack();
    else menu.navigate(controls);
  }
  const { run: shared } = nearby;
  if (shared && run) {
    // Either phone can vanish without a word, so what is earned is kept at once.
    payRun();
    if (shared instanceof HostRun || screen !== 'playing') shared.tick(now);
    if (screen !== 'playing') present(run);
  }
  const touchPlays = !!run && slots.owners[0] === TOUCH;
  document.body.classList.toggle('touch-play', touchPlays);
  const me = run?.players[seats[0]];
  const offer = run && me ? run.discoveries.offer(me) : undefined;
  touchControls.update(touchPlays && screen === 'playing', me ? 1 - Math.min(1, me.dodgeCooldown / me.stats.dodgeCooldown) : 1, !!offer);
  if (run) {
    hud.update(run, views, dt, slots.owners, offer);
    const alpha = shared && !(shared instanceof HostRun) ? shared.alpha(performance.now()) : accumulator / STEP;
    renderer.renderRun(run, seats, views, screen === 'playing' ? alpha : 1, screen === 'paused' || screen === 'levelup' ? 0 : dt);
  } else {
    renderer.renderShowcase(dt);
  }
  if (screen === 'playing' && run) frames.record(interval, performance.now() - started, run.enemies.length, detailLevel());
  watchQuality(interval);
}

function watchQuality(interval: number): void {
  if (screen !== 'playing' || save.data.settings.quality !== 'auto') return autoQuality.interrupt();
  const { level } = autoQuality;
  autoQuality.record(interval);
  if (autoQuality.level !== level) renderer.detail = DETAILS[autoQuality.level];
}

/** Read-only diagnostics for browser checks and profiling. It cannot change a Run. */
const diagnostics = {
  snapshot: () => ({
    screen,
    runsStarted,
    save: structuredClone(save.data),
    saveProblem: save.problem,
    nearby: nearby.summary(),
    slots: [...slots.owners],
    resources: renderer.resources(),
    frames: frames.summary(),
    canvas: [canvas.width, canvas.height],
    detail: detailLevel(),
    views: views.map((v) => ({ ...v })),
    run: run && {
      seed: run.seed,
      phase: run.phase,
      time: run.time,
      xp: run.xp,
      progress: run.progress,
      level: run.level,
      offers: run.offers.map((o) => ({ picked: o.picked, options: o.options.map((c) => ({ ...c })) })),
      kills: run.kills,
      currency: run.currency,
      purchases: run.purchases,
      endless: run.endless,
      modifiers: [...run.modifiers],
      bossesBeaten: run.waves.bossesBeaten,
      boss: run.boss && { x: run.boss.x, z: run.boss.z, hp: run.boss.hp, maxHp: run.boss.maxHp, act: run.boss.act, next: run.boss.next },
      enemies: run.enemies.length,
      crowd: run.enemies.reduce<Partial<Record<EnemyId, number>>>((all, e) => ({ ...all, [e.type]: (all[e.type] ?? 0) + 1 }), {}),
      hazards: run.hazards.map(({ kind, x, z, radius, age, total }) => ({ kind, x, z, radius, left: total - age })),
      gems: run.gems.length,
      shots: run.shots.length,
      discoveries: run.discoveries.list.map(({ id, kind, x, z, chest, progress, pack, done }) => ({ id, kind, x, z, chest: chest?.name, fromGong: !!chest?.fromGong, progress, pack, done })),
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
        loot: { ...p.loot },
      })),
    },
  }),
};
export type Diagnostics = typeof diagnostics;

type Shown = ReturnType<Diagnostics['snapshot']>;

/** Everything a player may pass on: how the game ran here, but no codes, addresses or names. */
function writeReport(): string {
  const now = diagnostics.snapshot();
  const { role, breaks } = now.nearby;
  const device = `Open Bonk ${__COMMIT__}, ${new Date().toISOString()}
${navigator.userAgent}
Screen ${window.screen.width}x${window.screen.height} @${devicePixelRatio}, window ${innerWidth}x${innerHeight}, canvas ${now.canvas.join('x')}, touch points ${navigator.maxTouchPoints}`;
  return [device, now.run && describePlay(now, now.run), (role || breaks.count) && describeLink(now.nearby)].filter(Boolean).join('\n\n');
}

function describePlay({ frames: f, detail, slots: owners, save: saved }: Shown, r: NonNullable<Shown['run']>): string {
  const steps = f.detail.min === f.detail.max ? `${f.detail.min}` : `${f.detail.min} to ${f.detail.max}`;
  return `Run: seed ${r.seed}, speed ${speed}x, ${r.players[seats[0]].character}, played by ${owners.join(' and ')}
At ${clock(r.time)}: ${r.phase}${r.endless ? ' (Endless)' : ''}, level ${r.level}, bosses beaten ${r.bossesBeaten}, ${r.enemies} enemies, ${saved.sardines} Sardines saved
Graphics: ${saved.settings.quality}, detail step ${detail} (0 is full)

Last ${f.seconds} s of play, ${f.frames} frames, without pauses or the first frame after them
Enemies ${f.enemies.min} to ${f.enemies.max}, mean ${f.enemies.mean}; detail step ${steps}
${f.fps} FPS
Frame ms: p50 ${f.interval.p50}, p95 ${f.interval.p95}, p99 ${f.interval.p99}, max ${f.interval.max}
Work ms: p50 ${f.work.p50}, p95 ${f.work.p95}, p99 ${f.work.p99}, max ${f.work.max}
Over 17.67 ms: ${(f.overBudget * 100).toFixed(2)}%`;
}

function describeLink({ role, phase, end, route, problem, trip, sent, received, breaks, run: shared }: Shown['nearby']): string {
  const range = (s: typeof trip) => (s ? `p50 ${s.p50}, p95 ${s.p95}, max ${s.max}` : 'not measured');
  return `Nearby: ${role ?? 'not connected'}, ${phase ?? 'no link'}${end ? ` (${end})` : ''}, route ${route || 'unknown'}, problem ${problem ?? 'none'}
Connections broken in a Run: ${breaks.count}${breaks.last ? `, last ${breaks.last}` : ''}
Last ${trip?.samples ?? 0} s of this connection, with pauses
Round trip ms: ${range(trip)}
Sent kbit/s: ${range(sent)}
Received kbit/s: ${range(received)}${shared ? `
Updates: ${shared.sent} sent, ${shared.received} received, ${shared.ignored} old or unreadable, largest sent ${shared.largest} bytes` : ''}`;
}
Object.assign(window, { openBonk: diagnostics });

showTitle();
/** An invite that was opened as a link. It never interrupts a Run or a Lobby. */
function followInvite(): void {
  const invite = takeInvite();
  if (invite && nearby.mending) nearby.takeInvite(invite);
  else if (invite && !run && !nearby.connected) showNearby(invite);
}
window.addEventListener('hashchange', followInvite);
followInvite();
requestAnimationFrame(frame);
