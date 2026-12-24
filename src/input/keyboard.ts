import { neutral, type Controls } from './controls.ts';

const GAME_KEYS = new Set(['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab']);

/** Keyboard and mouse, treated as one device. */
export class KeyboardMouse {
  sensitivity = 1;
  invertY = false;
  private readonly held = new Set<string>();
  private readonly pressed = new Set<string>();
  private mouseX = 0;
  private mouseY = 0;
  private dodgeClick = false;

  constructor(private readonly canvas: HTMLElement) {
    window.addEventListener('keydown', (e) => {
      if (GAME_KEYS.has(e.code)) e.preventDefault();
      if (e.repeat) return;
      this.held.add(e.code);
      this.pressed.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.held.delete(e.code));
    window.addEventListener('blur', () => this.release());
    document.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== canvas) return;
      this.mouseX += e.movementX;
      this.mouseY += e.movementY;
    });
    canvas.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement === canvas && e.button === 2) this.dodgeClick = true;
    });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  /** Captures the mouse for the camera. Browsers may refuse; Q/E still turn it. */
  capture(): void {
    if (document.pointerLockElement === this.canvas) return;
    try {
      void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
    } catch {
      // Pointer lock is an enhancement.
    }
  }

  releasePointer(): void {
    if (document.pointerLockElement) document.exitPointerLock();
  }

  release(): void {
    this.held.clear();
    this.pressed.clear();
    this.mouseX = this.mouseY = 0;
    this.dodgeClick = false;
  }

  sample(dt: number): Controls {
    const on = (...codes: string[]) => codes.some((c) => this.held.has(c));
    const hit = (...codes: string[]) => codes.some((c) => this.pressed.has(c));
    const c = neutral();
    c.moveX = Number(on('KeyD', 'ArrowRight')) - Number(on('KeyA', 'ArrowLeft'));
    c.moveY = Number(on('KeyW', 'ArrowUp')) - Number(on('KeyS', 'ArrowDown'));
    const turn = Number(on('KeyE')) - Number(on('KeyQ'));
    c.lookYaw = this.mouseX * 0.0024 * this.sensitivity + turn * 2.4 * dt;
    c.lookPitch = -this.mouseY * 0.002 * this.sensitivity * (this.invertY ? -1 : 1);
    c.jump = hit('Space');
    c.dodge = this.dodgeClick || hit('ShiftLeft', 'ShiftRight');
    c.confirm = hit('Enter', 'Space');
    c.back = hit('Backspace');
    c.menu = hit('Escape', 'KeyP');
    c.navX = Number(hit('KeyD', 'ArrowRight')) - Number(hit('KeyA', 'ArrowLeft'));
    c.navY = Number(hit('KeyS', 'ArrowDown')) - Number(hit('KeyW', 'ArrowUp'));
    this.pressed.clear();
    this.mouseX = this.mouseY = 0;
    this.dodgeClick = false;
    return c;
  }
}
