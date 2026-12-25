import { STICK_REACH, type TouchDevice, type TouchPart } from '../input/touch.ts';

/** Share of the screen, from the left, where a thumb becomes the stick. The rest turns the camera. */
const MOVE_SIDE = 0.45;

/**
 * Turns fingers on the play area into TouchDevice contacts and draws the
 * controls. The canvas stays the target, so touch can take over again while
 * the controls are hidden, and a mouse is left alone.
 */
export class TouchControls {
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;
  private readonly buttons: Record<'jump' | 'dodge' | 'buy' | 'pause', HTMLElement>;
  private readonly charge: HTMLElement;

  constructor(
    canvas: HTMLElement,
    private readonly root: HTMLElement,
    private readonly device: TouchDevice,
  ) {
    root.innerHTML = `<div class="stick" hidden><i></i></div>
      <button class="thumb dodge" tabindex="-1"><i></i><span>Dodge</span></button>
      <button class="thumb jump" tabindex="-1"><span>Jump</span></button>
      <button class="thumb buy" tabindex="-1" hidden><span>Buy</span></button>
      <button class="thumb pause" tabindex="-1" aria-label="Pause"><b></b><b></b></button>`;
    root.style.setProperty('--reach', `${STICK_REACH}px`);
    this.stick = root.querySelector('.stick')!;
    this.knob = root.querySelector('.stick i')!;
    this.buttons = { buy: root.querySelector('.buy')!, jump: root.querySelector('.jump')!, dodge: root.querySelector('.dodge')!, pause: root.querySelector('.pause')! };
    this.charge = root.querySelector('.dodge i')!;

    const listen = (target: HTMLElement, part: (e: PointerEvent) => TouchPart) => {
      target.addEventListener('pointerdown', (e) => {
        if (e.pointerType !== 'mouse') device.press(e.pointerId, part(e), e.clientX, e.clientY);
      });
      // A finger stays with the element it landed on, wherever it slides.
      target.addEventListener('pointermove', (e) => device.move(e.pointerId, e.clientX, e.clientY));
      target.addEventListener('pointerup', (e) => device.release(e.pointerId));
      for (const end of ['pointercancel', 'lostpointercapture'] as const) {
        target.addEventListener(end, (e) => device.cancel(e.pointerId));
      }
      // Keeps a playing thumb from zooming, selecting or clicking. Menus are not affected.
      target.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
      target.addEventListener('contextmenu', (e) => e.preventDefault());
    };
    listen(canvas, (e) => (e.clientX < innerWidth * MOVE_SIDE ? 'move' : 'look'));
    listen(this.buttons.buy, () => 'buy');
    listen(this.buttons.jump, () => 'jump');
    listen(this.buttons.dodge, () => 'dodge');
    listen(this.buttons.pause, () => 'pause');
  }

  /** `dodgeReady` goes from 0, just used, to 1, available. */
  update(visible: boolean, dodgeReady: number, inReach: boolean): void {
    this.root.hidden = !visible;
    this.buttons.buy.hidden = !visible || !inReach;
    if (!visible) return;
    for (const part of ['jump', 'dodge'] as const) this.buttons[part].classList.toggle('held', this.device.holds(part));
    this.buttons.dodge.classList.toggle('waiting', dodgeReady < 1);
    this.charge.style.transform = `scaleY(${dodgeReady})`;
    const stick = this.device.stick();
    this.stick.hidden = !stick;
    if (!stick) return;
    this.stick.style.transform = `translate(${stick.x}px, ${stick.y}px)`;
    this.knob.style.transform = `translate(${stick.leanX * STICK_REACH}px, ${stick.leanY * STICK_REACH}px)`;
  }
}
