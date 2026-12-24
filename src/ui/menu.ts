import type { Controls } from '../input/controls.ts';
import { PressGuard } from '../input/press-guard.ts';

/**
 * Overlay menus. Buttons carry `data-action`; keyboard, mouse and gamepads all
 * end up in the same `onAction` callback.
 */
export class MenuLayer {
  private onAction: (action: string) => void = () => {};
  private readonly guard = new PressGuard();

  constructor(private readonly root: HTMLElement) {
    root.addEventListener('click', (e) => {
      const button = (e.target as HTMLElement).closest<HTMLElement>('[data-action]');
      if (button && this.guard.allows(e)) this.onAction(button.dataset.action!);
    });
    // Enter and Space reach us through the input layer, never as native clicks too.
    root.addEventListener('keydown', (e) => {
      if (e.code === 'Enter' || e.code === 'Space' || e.code === 'NumpadEnter') e.preventDefault();
    });
    root.addEventListener('keyup', (e) => {
      if (e.code === 'Space') e.preventDefault();
    });
  }

  get open(): boolean {
    return this.root.childElementCount > 0;
  }

  show(html: string, onAction: (action: string) => void, options: { focus?: string; guardMs?: number } = {}): void {
    const { focus, guardMs = 0 } = options;
    this.root.innerHTML = html;
    this.onAction = onAction;
    this.guard.start(guardMs);
    const target = focus ? this.root.querySelector<HTMLElement>(`[data-action="${focus}"]`) : null;
    (target ?? this.root.querySelector<HTMLElement>('[data-action]'))?.focus({ focusVisible: true } as FocusOptions);
  }

  close(): void {
    this.root.innerHTML = '';
    this.onAction = () => {};
  }

  navigate(c: Controls): void {
    if (!this.open) return;
    const accepts = this.guard.frame();
    if (c.navX || c.navY) this.move(c.navX, c.navY);
    // A guarded menu ignores buttons mashed during the action that led to it.
    if (c.confirm && accepts) {
      const active = document.activeElement as HTMLElement | null;
      if (active && this.root.contains(active) && active.dataset.action) this.onAction(active.dataset.action);
    }
  }

  /** Moves focus to the closest button in the pressed direction. */
  private move(dx: number, dy: number): void {
    const buttons = [...this.root.querySelectorAll<HTMLElement>('[data-action]')];
    const active = document.activeElement as HTMLElement;
    if (!buttons.includes(active)) {
      buttons[0]?.focus();
      return;
    }
    const from = active.getBoundingClientRect();
    let best: HTMLElement | undefined;
    let bestScore = Infinity;
    for (const b of buttons) {
      if (b === active) continue;
      const to = b.getBoundingClientRect();
      const x = to.left + to.width / 2 - (from.left + from.width / 2);
      const y = to.top + to.height / 2 - (from.top + from.height / 2);
      const gapX = Math.abs(x) - (to.width + from.width) / 2;
      const gapY = Math.abs(y) - (to.height + from.height) / 2;
      // Only buttons entirely on that side count, so a wide one below is never "to the right".
      if (x * dx + y * dy <= 0 || (dx ? gapX : gapY) < -8) continue;
      const [along, aside, offset] = dx ? [gapX, gapY, y] : [gapY, gapX, x];
      const score = along + Math.max(0, aside) * 2 + Math.abs(offset) / 10;
      if (score < bestScore) {
        bestScore = score;
        best = b;
      }
    }
    best?.focus({ focusVisible: true } as FocusOptions);
    best?.scrollIntoView({ block: 'nearest' });
  }
}

export const clock = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;
