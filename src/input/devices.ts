import { neutral, type Controls } from './controls.ts';
import { GamepadDevice, type PadState } from './gamepad.ts';

/** `keyboard`, `touch`, or one connection of one controller. A reconnected controller gets a new id. */
export type DeviceId = string;
export const KEYBOARD: DeviceId = 'keyboard';
/** Plays solo only: it never confirms, so it cannot claim a slot. */
export const TOUCH: DeviceId = 'touch';

/** What every device wants this frame. */
export type Sampled = ReadonlyMap<DeviceId, Controls>;

type Pads = readonly ((PadState & Pick<Gamepad, 'index' | 'connected'>) | null)[];

/** Samples every input device once per frame. */
export class Devices {
  private readonly pads = new Map<number, { id: DeviceId; device: GamepadDevice }>();
  private readonly seen = new Set<number>();
  private connections = 0;

  constructor(
    private readonly keyboard: { sample(dt: number): Controls },
    private readonly readPads: () => Pads,
    private readonly touch?: { sample(): Controls },
  ) {}

  /** The browser may reuse an index for another controller, so the old id ends here. */
  disconnected(index: number): void {
    this.pads.delete(index);
  }

  sample(dt: number): Sampled {
    const sampled = new Map<DeviceId, Controls>([[KEYBOARD, this.keyboard.sample(dt)]]);
    if (this.touch) sampled.set(TOUCH, this.touch.sample());
    const present = new Set<number>();
    for (const pad of this.readPads()) {
      if (!pad?.connected || pad.buttons.length < 10) continue;
      present.add(pad.index);
      let entry = this.pads.get(pad.index);
      if (!entry) {
        entry = { id: `pad${pad.index + 1}#${++this.connections}`, device: new GamepadDevice() };
        this.pads.set(pad.index, entry);
        // Buttons already down while a controller comes back are not an answer to anything.
        if (this.seen.has(pad.index)) entry.device.sample(pad, 0);
        this.seen.add(pad.index);
      }
      sampled.set(entry.id, entry.device.sample(pad, dt));
    }
    for (const index of [...this.pads.keys()]) if (!present.has(index)) this.pads.delete(index);
    return sampled;
  }
}

export const deviceName = (id: DeviceId) =>
  id === KEYBOARD ? 'Keyboard and mouse' : id === TOUCH ? 'Touchscreen' : `Controller ${id.slice(3, id.indexOf('#'))}`;

export const isActive = (c: Controls) =>
  c.buy || c.jump || c.dodge || c.confirm || c.menu || c.moveX !== 0 || c.moveY !== 0 || c.lookYaw !== 0 || c.lookPitch !== 0;

/** Several devices acting as one, without adding their speeds together. */
export function merge(all: Iterable<Controls>): Controls {
  const out = neutral();
  const stronger = (a: number, b: number) => (Math.abs(b) > Math.abs(a) ? b : a);
  for (const c of all) {
    out.moveX = stronger(out.moveX, c.moveX);
    out.moveY = stronger(out.moveY, c.moveY);
    out.lookYaw = stronger(out.lookYaw, c.lookYaw);
    out.lookPitch = stronger(out.lookPitch, c.lookPitch);
    out.navX = stronger(out.navX, c.navX);
    out.navY = stronger(out.navY, c.navY);
    out.jump ||= c.jump;
    out.buy ||= c.buy;
    out.dodge ||= c.dodge;
    out.confirm ||= c.confirm;
    out.back ||= c.back;
    out.menu ||= c.menu;
  }
  return out;
}
