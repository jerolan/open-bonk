import { neutral, type Controls } from './controls.ts';

const DEAD_ZONE = 0.18;
const NAV_THRESHOLD = 0.6;

/** Removes stick drift and rescales so a small tilt still means a slow walk. */
function stick(x = 0, y = 0): [number, number] {
  const length = Math.hypot(x, y);
  if (length < DEAD_ZONE) return [0, 0];
  const scale = Math.min(1, (length - DEAD_ZONE) / (1 - DEAD_ZONE - 0.05)) / length;
  return [x * scale, y * scale];
}

export type PadState = Pick<Gamepad, 'axes' | 'buttons'>;

/** One connected controller in the browser's standard layout. */
export class GamepadDevice {
  private held: boolean[] = [];
  private navHeld = '';
  private navRepeat = 0;

  sample(pad: PadState, dt: number): Controls {
    const down = pad.buttons.map((b) => b.pressed || b.value > 0.5);
    const hit = (...buttons: number[]) => buttons.some((i) => down[i] && !this.held[i]);
    const c = neutral();
    const [mx, my] = stick(pad.axes[0], pad.axes[1]);
    const [lx, ly] = stick(pad.axes[2], pad.axes[3]);
    c.moveX = mx;
    c.moveY = -my;
    c.lookYaw = lx * Math.abs(lx) * 3.4 * dt;
    c.lookPitch = -ly * Math.abs(ly) * 2 * dt;
    c.jump = c.confirm = hit(0);
    c.buy = hit(3);
    c.dodge = hit(1, 2, 5, 7);
    c.back = hit(1);
    c.menu = hit(9);

    const navX = Number(down[15] || mx > NAV_THRESHOLD) - Number(down[14] || mx < -NAV_THRESHOLD);
    const navY = Number(down[13] || my > NAV_THRESHOLD) - Number(down[12] || my < -NAV_THRESHOLD);
    const direction = `${navX},${navY}`;
    this.navRepeat -= dt;
    if (direction !== this.navHeld || this.navRepeat <= 0) {
      this.navRepeat = direction === this.navHeld ? 0.16 : 0.42;
      c.navX = navX;
      c.navY = navY;
    }
    this.navHeld = direction;
    this.held = down;
    return c;
  }
}
