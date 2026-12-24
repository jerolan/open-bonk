import type { Page } from '@playwright/test';

interface State {
  axes?: number[];
  buttons?: number[];
}
interface FakePads {
  set(index: number, state: State): void;
  connect(index: number): void;
  disconnect(index: number): void;
}
type FakeWindow = { fakePads: FakePads };

/** Replaces the Gamepad API with scripted controllers. This is synthetic input, not hardware proof. */
export async function installPads(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const pads: (object | null)[] = [null, null, null, null];
    const states = pads.map(() => ({ axes: [0, 0, 0, 0], buttons: [] as number[] }));
    navigator.getGamepads = () => pads as (Gamepad | null)[];
    const pad = (index: number) => ({
      index,
      connected: true,
      mapping: 'standard',
      get axes() {
        return states[index].axes;
      },
      get buttons() {
        return Array.from({ length: 17 }, (_, i) => {
          const pressed = states[index].buttons.includes(i);
          return { pressed, touched: pressed, value: Number(pressed) };
        });
      },
    });
    const fakePads: FakePads = {
      set: (index, state) => void Object.assign(states[index], { axes: [0, 0, 0, 0], buttons: [] }, state),
      connect: (index) => void (pads[index] = pad(index)),
      disconnect: (index) => {
        const gamepad = pads[index];
        pads[index] = null;
        window.dispatchEvent(Object.assign(new Event('gamepaddisconnected'), { gamepad }));
      },
    };
    Object.assign(window, { fakePads });
  });
}

export const connect = (page: Page, index: number) =>
  page.evaluate((i) => (window as unknown as FakeWindow).fakePads.connect(i), index);
export const disconnect = (page: Page, index: number) =>
  page.evaluate((i) => (window as unknown as FakeWindow).fakePads.disconnect(i), index);
export const hold = (page: Page, index: number, state: State) =>
  page.evaluate(([i, s]) => (window as unknown as FakeWindow).fakePads.set(i, s), [index, state] as const);

/** Presses and releases, leaving at least one rendered frame in each state. */
export async function tap(page: Page, index: number, button: number): Promise<void> {
  const frame = () => page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await hold(page, index, { buttons: [button] });
  await frame();
  await hold(page, index, {});
  await frame();
}
