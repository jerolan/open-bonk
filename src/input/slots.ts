import { neutral, type Controls } from './controls.ts';
import { isActive, merge, type DeviceId, type Sampled } from './devices.ts';

/**
 * Which device plays for which player. A slot only changes owner when a device
 * explicitly claims it, so a reconnected controller never takes over a partner.
 */
export class PlayerSlots {
  readonly owners: (DeviceId | null)[];

  constructor(count: number) {
    this.owners = Array<DeviceId | null>(count).fill(null);
  }

  get full(): boolean {
    return !this.owners.includes(null);
  }

  slotOf(device: DeviceId): number {
    return this.owners.indexOf(device);
  }

  /** Gives a free slot to a device without one. Returns the slot, or -1. */
  claim(device: DeviceId): number {
    const slot = this.owners.indexOf(null);
    if (slot < 0 || this.slotOf(device) >= 0) return -1;
    this.owners[slot] = device;
    return slot;
  }

  release(slot: number): void {
    this.owners[slot] = null;
  }

  /** Frees the slots whose device is gone. Returns true when one was lost. */
  dropMissing(sampled: Sampled): boolean {
    let lost = false;
    this.owners.forEach((owner, slot) => {
      if (owner === null || sampled.has(owner)) return;
      this.release(slot);
      lost = true;
    });
    return lost;
  }

  /** Playing alone, whichever device was touched last is yours. */
  followActiveDevice(sampled: Sampled): void {
    if (this.owners.length > 1) return;
    for (const [device, controls] of sampled) if (isActive(controls)) this.owners[0] = device;
  }

  controls(slot: number, sampled: Sampled): Controls {
    const owner = this.owners[slot];
    return (owner !== null && sampled.get(owner)) || neutral();
  }

  /** Input from every device that holds a slot, for shared menus. */
  owned(sampled: Sampled): Controls {
    return merge(this.owners.map((_, slot) => this.controls(slot, sampled)));
  }
}
