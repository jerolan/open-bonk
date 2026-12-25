import { neutral, type Controls } from './controls.ts';

/** Thumb travel from rest to full speed, in CSS pixels. */
export const STICK_REACH = 56;
const DEAD_ZONE = 0.16;
/** Radians per CSS pixel of drag. */
const YAW = 0.0075;
const PITCH = 0.0055;

/** What a finger does is decided where it lands, and stays so until it lifts. */
export type TouchPart = 'move' | 'look' | 'jump' | 'dodge' | 'buy' | 'pause';

interface Contact {
  part: TouchPart;
  startX: number;
  startY: number;
  x: number;
  y: number;
  /** A completed tap of the same part shared its sample, so canceling this one revokes nothing. */
  backed?: boolean;
}

/** The touchscreen as one input device. Knows fingers, not elements. */
export class TouchDevice {
  private readonly contacts = new Map<number, Contact>();
  /** Buttons pressed since the last sample. Holding one adds nothing. */
  private readonly pressed = new Set<Contact>();
  private lookX = 0;
  private lookY = 0;
  private listening = false;

  constructor(private readonly cancelPending?: (part: 'jump' | 'buy' | 'dodge') => void) {}

  /** Only play listens. Either way, every finger already down is forgotten. */
  listen(on: boolean): void {
    this.listening = on;
    this.clear();
  }

  clear(): void {
    this.contacts.clear();
    this.pressed.clear();
    this.lookX = this.lookY = 0;
  }

  press(id: number, part: TouchPart, x: number, y: number): void {
    // One finger per part: a resting palm cannot fight the thumb.
    if (!this.listening || this.holding(part)) return;
    const contact = { part, startX: x, startY: y, x, y };
    this.contacts.set(id, contact);
    this.pressed.add(contact);
  }

  move(id: number, x: number, y: number): void {
    const contact = this.contacts.get(id);
    if (!contact) return;
    if (contact.part === 'look') {
      this.lookX += x - contact.x;
      this.lookY += y - contact.y;
    }
    contact.x = x;
    contact.y = y;
  }

  release(id: number): void {
    this.contacts.delete(id);
  }

  cancel(id: number): void {
    const contact = this.contacts.get(id);
    if (!contact) return; // A completed tap survives lostpointercapture.
    const { part, backed } = contact;
    const sampled = !this.pressed.delete(contact);
    if (sampled && !backed && (part === 'jump' || part === 'buy' || part === 'dodge')) this.cancelPending?.(part);
    this.contacts.delete(id);
  }

  holds(part: TouchPart): boolean {
    return !!this.holding(part);
  }

  /** Where the floating stick is and how far it leans, from -1 to 1 and +y down. */
  stick(): { x: number; y: number; leanX: number; leanY: number } | null {
    const contact = this.holding('move');
    if (!contact) return null;
    const dx = (contact.x - contact.startX) / STICK_REACH;
    const dy = (contact.y - contact.startY) / STICK_REACH;
    const limit = Math.max(1, Math.hypot(dx, dy));
    return { x: contact.startX, y: contact.startY, leanX: dx / limit, leanY: dy / limit };
  }

  sample(): Controls {
    const c = neutral();
    const stick = this.stick();
    const length = stick ? Math.hypot(stick.leanX, stick.leanY) : 0;
    if (stick && length > DEAD_ZONE) {
      const scale = (length - DEAD_ZONE) / (1 - DEAD_ZONE) / length;
      c.moveX = stick.leanX * scale;
      c.moveY = 0 - stick.leanY * scale;
    }
    c.lookYaw = this.lookX * YAW;
    c.lookPitch = 0 - this.lookY * PITCH;
    for (const contact of this.pressed) {
      const { part } = contact;
      if (part === 'pause') c.menu = true;
      if (part === 'jump' || part === 'buy' || part === 'dodge') {
        contact.backed = c[part];
        c[part] = true;
      }
    }
    this.pressed.clear();
    this.lookX = this.lookY = 0;
    return c;
  }

  private holding(part: TouchPart): Contact | undefined {
    for (const contact of this.contacts.values()) if (contact.part === part) return contact;
    return undefined;
  }
}
