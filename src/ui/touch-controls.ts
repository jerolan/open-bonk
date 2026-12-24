import { STICK_REACH, type TouchDevice } from '../input/touch.ts';

/** Share of the screen, from the left, where a thumb becomes the stick. */
const MOVE_SIDE = 0.45;

/**
 * Turns fingers on the play area into TouchDevice contacts and draws the
 * controls. The canvas stays the target, so touch can take over again while
 * the controls are hidden, and a mouse is left alone.
 */
export class TouchControls {
  private readonly stick: HTMLElement;
  private readonly knob: HTMLElement;

  constructor(
    canvas: HTMLElement,
    private readonly root: HTMLElement,
    private readonly device: TouchDevice,
  ) {
    root.innerHTML = '<div class="stick" hidden><i></i></div>';
    root.style.setProperty('--reach', `${STICK_REACH}px`);
    this.stick = root.querySelector('.stick')!;
    this.knob = root.querySelector('.stick i')!;

    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse') return;
      if (e.clientX < innerWidth * MOVE_SIDE) device.press(e.pointerId, 'move', e.clientX, e.clientY);
    });
    for (const target of [canvas, root]) {
      target.addEventListener('pointermove', (e) => device.move(e.pointerId, e.clientX, e.clientY));
      for (const end of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
        target.addEventListener(end, (e) => device.release(e.pointerId));
      }
      // Keeps a playing thumb from zooming, selecting or clicking. Menus are not affected.
      target.addEventListener('touchstart', (e) => e.preventDefault(), { passive: false });
      target.addEventListener('contextmenu', (e) => e.preventDefault());
    }
  }

  update(visible: boolean): void {
    this.root.hidden = !visible;
    const stick = visible ? this.device.stick() : null;
    this.stick.hidden = !stick;
    if (!stick) return;
    this.stick.style.transform = `translate(${stick.x}px, ${stick.y}px)`;
    this.knob.style.transform = `translate(${stick.leanX * STICK_REACH}px, ${stick.leanY * STICK_REACH}px)`;
  }
}
