/** What a player wants this frame, whatever device it came from. */
export interface Controls {
  /** Stick space: +x right, +y forward. */
  moveX: number;
  moveY: number;
  /** Camera turn in radians this frame: +yaw right, +pitch up. */
  lookYaw: number;
  lookPitch: number;
  jump: boolean;
  dodge: boolean;
  buy: boolean;
  confirm: boolean;
  back: boolean;
  menu: boolean;
  navX: number;
  navY: number;
}

export const neutral = (): Controls => ({
  moveX: 0,
  moveY: 0,
  lookYaw: 0,
  lookPitch: 0,
  jump: false,
  dodge: false,
  buy: false,
  confirm: false,
  back: false,
  menu: false,
  navX: 0,
  navY: 0,
});

/** Keep button edges across render frames until the next simulation step. */
export class PlayInput {
  moveX = 0;
  moveZ = 0;
  jump = false;
  dodge = false;
  buy = false;

  private owner: string | null = null;

  latch(owner: string | null, c: Controls): void {
    if (owner !== this.owner) this.clearPresses();
    this.owner = owner;
    this.jump ||= c.jump;
    this.buy ||= c.buy;
    this.dodge ||= c.dodge;
  }

  clearPresses(): void {
    this.buy = this.jump = this.dodge = false;
  }
}
