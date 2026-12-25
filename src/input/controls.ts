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
