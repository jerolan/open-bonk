import { FrameStats } from './frame-stats.ts';
import { PlayInput, type Controls } from './input/controls.ts';
import { Devices, KEYBOARD, merge, TOUCH, type Sampled } from './input/devices.ts';
import { KeyboardMouse } from './input/keyboard.ts';
import { PlayerSlots } from './input/slots.ts';
import { TouchDevice } from './input/touch.ts';
import { AutoQuality, DETAILS } from './render/quality.ts';
import { GameRenderer, type ViewAngles } from './render/renderer.ts';
import type { Settings } from './save.ts';
import type { Run } from './sim/run.ts';
import { STEP, type PlayerInput } from './sim/types.ts';
import { Hud } from './ui/hud.ts';
import { LevelUpLayer } from './ui/levelup.ts';
import { MenuLayer } from './ui/menu.ts';
import { TouchControls } from './ui/touch-controls.ts';

export interface StageHooks {
  settings: () => Settings;
  /** Somebody pressed one of the offered Upgrades. */
  choose: (player: number, index: number) => void;
  /** The player looked away, or cannot see the game: whatever is running should pause. */
  interrupt: () => void;
}

/**
 * Plays and shows a Run on this device: canvas, inputs, camera, HUD and the fixed-step clock.
 * It knows nothing about saves, screens or partners, so every entry point plays the same game.
 */
export class Stage {
  readonly canvas = document.querySelector<HTMLCanvasElement>('#game')!;
  readonly overlay = document.querySelector<HTMLElement>('#overlay')!;
  readonly renderer = new GameRenderer(this.canvas);
  readonly keyboard = new KeyboardMouse(this.canvas);
  readonly touch: TouchDevice = new TouchDevice((part) => {
    if (this.slots.owners[0] === TOUCH && this.latched[0]) this.latched[0][part] = false;
  });
  readonly devices = new Devices(this.keyboard, () => navigator.getGamepads?.() ?? [], this.touch);
  readonly menu = new MenuLayer(this.overlay);
  readonly levelUp: LevelUpLayer;
  readonly hud = new Hud(document.querySelector('#hud')!);
  readonly frames = new FrameStats();
  slots = new PlayerSlots(1);
  /** The players of the Run that play on this device. Slots, views and inputs follow this order. */
  seats: number[] = [0];
  views: ViewAngles[] = [];
  latched: PlayInput[] = [];
  private manualLook: number[] = [];
  private accumulator = 0;
  private playing = false;
  /** Whether the last thing pressed was the screen, rather than a mouse or a key. */
  private touching = false;
  private readonly touchControls = new TouchControls(this.canvas, document.querySelector('#touch')!, this.touch);
  private readonly autoQuality = new AutoQuality();
  private readonly rotate = document.querySelector<HTMLElement>('#rotate')!;
  private readonly upright = matchMedia('(orientation: portrait)');
  private readonly coarse = matchMedia('(pointer: coarse)');

  constructor(private readonly hooks: StageHooks) {
    this.levelUp = new LevelUpLayer(this.overlay, hooks.choose);
    window.addEventListener('pointerdown', (e) => (this.touching = e.pointerType !== 'mouse'), { capture: true });
    window.addEventListener('keydown', () => (this.touching = false), { capture: true });
    document.addEventListener('pointerlockchange', () => {
      // Esc releases the mouse before the page sees the key, so treat that as pause.
      if (!document.pointerLockElement && this.playing) hooks.interrupt();
    });
    window.addEventListener('blur', () => hooks.interrupt());
    // Phones switch apps and lock without always telling the window.
    document.addEventListener('visibilitychange', () => document.hidden && hooks.interrupt());
    window.addEventListener('gamepaddisconnected', (e) => this.devices.disconnected(e.gamepad.index));
    this.canvas.addEventListener('click', () => this.captureMouse());
    window.addEventListener('resize', () => this.scaleUi());
  }

  // --- Screens and settings -------------------------------------------------

  /** Every screen starts without input left over from the one before. */
  enter(playing: boolean): void {
    this.playing = playing;
    this.touch.listen(playing && this.slots.owners.length === 1);
    for (const input of this.latched) input.clearPresses();
    if (!playing) return;
    // A mouse or touch choice can resume play between keyboard samples.
    this.keyboard.clearPresses();
    this.frames.interrupt();
  }

  applySettings(): void {
    this.renderer.effects.reduced = this.hooks.settings().calmEffects;
    this.renderer.detail = DETAILS[this.detailLevel];
    this.scaleUi();
  }

  /** 0 is full detail. */
  get detailLevel(): number {
    const { quality } = this.hooks.settings();
    return quality === 'auto' ? this.autoQuality.level : quality === 'high' ? 0 : DETAILS.length - 1;
  }

  /** Text keeps its apparent size from a small window up to a large monitor. */
  private scaleUi(): void {
    const scale = Math.max(0.75, Math.min(2.2, innerHeight / 820, innerWidth / 900)) * (this.hooks.settings().largeText ? 1.2 : 1);
    document.documentElement.style.setProperty('--ui-scale', String(scale));
  }

  /** Phones play in landscape. Turning one upright covers everything, and the Run waits behind it. */
  mustRotate(): boolean {
    const gate = this.upright.matches && (this.coarse.matches || this.slots.owners[0] === TOUCH);
    const covered = !this.rotate.hidden;
    if (gate && !covered) this.hooks.interrupt();
    this.rotate.hidden = !gate;
    // What the first frame after turning back brings was still pressed behind the gate.
    return gate || covered;
  }

  // --- Who plays --------------------------------------------------------------

  /** Gets ready to show a new Run to the players at `here`. */
  seat(run: Run, here: number[]): void {
    this.seats = here;
    this.views = here.map(() => ({ yaw: Math.PI, pitch: 0.38 }));
    this.latched = here.map(() => new PlayInput());
    this.manualLook = here.map(() => 0);
    this.accumulator = 0;
    this.hud.build(run, here);
    this.frames.reset();
    this.autoQuality.newRun();
  }

  /** Gives a solo Run without a device to whatever was just used. */
  claimAlone(): void {
    if (this.slots.owners.length === 1) this.slots.claim(this.touching ? TOUCH : KEYBOARD);
  }

  /** Lets a device without a player take over a slot whose controller was lost. */
  claimLostSlots(sampled: Sampled): boolean {
    if (this.slots.full) return false;
    for (const [device, c] of sampled) if (c.confirm && this.slots.claim(device) >= 0) return true;
    return false;
  }

  captureMouse(): void {
    if (this.playing && this.slots.slotOf(KEYBOARD) >= 0) this.keyboard.capture();
  }

  // --- Upgrades ---------------------------------------------------------------

  /** Takes an Upgrade, and says what to show next unless a partner still has to choose. */
  take(run: Run, player: number, index: number): 'playing' | 'levelup' | undefined {
    const { level } = run;
    if (!run.choose(player, index)) return undefined;
    if (run.phase === 'active') return 'playing';
    if (run.level > level) return 'levelup';
    this.levelUp.refresh();
    return undefined;
  }

  /** Moves the cursors of the open choice. Returns true when somebody asked for a pause instead. */
  updateLevelUp(run: Run, sampled: Sampled): boolean {
    const { slots, seats, levelUp } = this;
    if (slots.dropMissing(sampled)) return true;
    if (this.claimLostSlots(sampled)) {
      levelUp.refresh();
      return false;
    }
    slots.followActiveDevice(sampled);
    if (slots.owned(sampled).menu || sampled.get(KEYBOARD)!.menu) return true;
    const alone = seats.length === 1;
    const controls = seats.map((_, i) => (alone ? merge(sampled.values()) : slots.controls(i, sampled)));
    const { level } = run;
    controls.forEach((c, i) => {
      // Each press answers the offer the player was looking at, never the next one.
      if (run.level === level) levelUp.navigate(seats[i], c);
    });
    return false;
  }

  // --- Play -------------------------------------------------------------------

  /** Reads what everyone on this device wants. Returns true when somebody asked for a pause instead. */
  steer(sampled: Sampled, dt: number): boolean {
    const { slots } = this;
    if (slots.dropMissing(sampled)) return true;
    slots.followActiveDevice(sampled);
    this.claimLostSlots(sampled);
    if (slots.owned(sampled).menu || sampled.get(KEYBOARD)!.menu) return true;
    this.seats.forEach((_, i) => this.turn(i, slots.controls(i, sampled), dt));
    return false;
  }

  /** Turns stick-space controls into world-space intent and moves the camera. */
  private turn(index: number, c: Controls, dt: number): void {
    const { cameraAssist, cameraSpeed, invertY } = this.hooks.settings();
    const view = this.views[index];
    view.yaw -= c.lookYaw * cameraSpeed;
    view.pitch = Math.min(1.25, Math.max(-0.05, view.pitch - c.lookPitch * cameraSpeed * (invertY ? -1 : 1)));
    this.manualLook[index] = c.lookYaw || c.lookPitch ? 1.1 : Math.max(0, this.manualLook[index] - dt);
    const forwardX = Math.sin(view.yaw);
    const forwardZ = Math.cos(view.yaw);
    const input = this.latched[index];
    input.moveX = forwardX * c.moveY - forwardZ * c.moveX;
    input.moveZ = forwardZ * c.moveY + forwardX * c.moveX;
    input.latch(this.slots.owners[index], c);
    if (cameraAssist && this.manualLook[index] === 0 && c.moveX) {
      // Eases behind the direction of travel; walking toward the camera never flips it.
      view.yaw -= c.moveX * (c.moveY < -0.3 ? 0.4 : 1) * 1.35 * dt;
    }
  }

  /**
   * Takes the fixed steps that are due. A higher speed takes more of them and never longer ones,
   * and a device that cannot keep up falls behind instead of skipping any.
   */
  advance(run: Run, dt: number, speed = 1, inputs: readonly PlayerInput[] = this.latched, prepare?: () => void): number {
    let steps = 0;
    this.accumulator = Math.min(this.accumulator + dt * speed, STEP * 6 * speed);
    while (this.accumulator >= STEP && run.phase === 'active') {
      this.accumulator -= STEP;
      prepare?.();
      run.step(inputs);
      steps++;
      for (const input of this.latched) input.clearPresses();
    }
    return steps;
  }

  /** How far the clock is between the last step and the next. */
  get alpha(): number {
    return this.accumulator / STEP;
  }

  // --- Show -------------------------------------------------------------------

  draw(run: Run | undefined, dt: number, { frozen = false, alpha = this.alpha } = {}): void {
    const { slots, seats, views, playing } = this;
    const touchPlays = !!run && slots.owners[0] === TOUCH;
    document.body.classList.toggle('touch-play', touchPlays);
    const me = run?.players[seats[0]];
    const offer = run && me ? run.discoveries.offer(me) : undefined;
    this.touchControls.update(touchPlays && playing, me ? 1 - Math.min(1, me.dodgeCooldown / me.stats.dodgeCooldown) : 1, !!offer);
    if (!run) return this.renderer.renderShowcase(dt);
    this.hud.update(run, views, dt, slots.owners, offer);
    this.renderer.renderRun(run, seats, views, playing ? alpha : 1, frozen ? 0 : dt);
  }

  /** Call at the end of every frame. */
  measure(run: Run | undefined, interval: number, work: number): void {
    if (this.playing && run) this.frames.record(interval, work, run.enemies.length, this.detailLevel);
    if (!this.playing || this.hooks.settings().quality !== 'auto') return this.autoQuality.interrupt();
    const { level } = this.autoQuality;
    this.autoQuality.record(interval);
    if (this.autoQuality.level !== level) this.renderer.detail = DETAILS[this.autoQuality.level];
  }
}
