/** A finger that traveled further was scrolling. */
const TAP_SLOP = 12;

/**
 * Reports every press on an element once, with the moment it began.
 *
 * Browsers make no click for a finger that taps while another one rests on the
 * screen, which is how a thumb still on the stick meets a Level-up. So taps are
 * read from the touches themselves, and the click that may follow is dropped.
 */
export function onPress(root: HTMLElement, selector: string, act: (target: HTMLElement, began: number) => void): void {
  const target = (e: Event) => (e.target as HTMLElement).closest<HTMLElement>(selector);
  const taps = new Map<number, { on: HTMLElement; x: number; y: number; began: number }>();
  let began = 0;

  root.addEventListener(
    'touchstart',
    (e) => {
      const on = target(e);
      if (!on || on.matches(':disabled')) return;
      for (const { identifier, clientX, clientY } of e.changedTouches) taps.set(identifier, { on, x: clientX, y: clientY, began: e.timeStamp });
    },
    { passive: true },
  );
  root.addEventListener('touchend', (e) => {
    for (const { identifier, clientX, clientY } of e.changedTouches) {
      const tap = taps.get(identifier);
      taps.delete(identifier);
      if (!tap || Math.hypot(clientX - tap.x, clientY - tap.y) > TAP_SLOP) continue;
      // The next screen may put another button right under this finger.
      if (e.cancelable) e.preventDefault();
      if (tap.on.isConnected) act(tap.on, tap.began);
    }
  });
  root.addEventListener('touchcancel', (e) => {
    for (const { identifier } of e.changedTouches) taps.delete(identifier);
  });

  root.addEventListener('pointerdown', (e) => (began = e.timeStamp), { capture: true });
  root.addEventListener('click', (e) => {
    const on = target(e);
    // Without a pointer, as from assistive technology, the click is the whole press.
    if (on) act(on, e.detail ? began : e.timeStamp);
  });
}
