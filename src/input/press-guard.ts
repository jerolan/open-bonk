/**
 * Ignores buttons mashed while a screen was only just opening. Input arrives
 * once per frame, so after a slow frame a press can be much older than it
 * looks: it only counts if the frame before it was already past the guard.
 */
export class PressGuard {
  private opensAt = 0;
  private settled = true;

  constructor(private readonly now: () => number = () => performance.now()) {}

  start(ms: number): void {
    this.opensAt = this.now() + ms;
    this.settled = ms <= 0;
  }

  /** Call exactly once per frame, whether or not anything was pressed. */
  frame(): boolean {
    const accepts = this.settled;
    this.settled ||= this.now() >= this.opensAt;
    return accepts;
  }

  /** Browser events carry the moment they happened. */
  allows(event: Event): boolean {
    return event.timeStamp >= this.opensAt;
  }
}
