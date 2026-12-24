/**
 * Ignores buttons mashed while a screen was only just opening. Time counts
 * from the first frame after it was drawn, because nobody can answer what they
 * have not seen. Input arrives once per frame, so after a slow one a press can
 * be much older than it looks: it only counts if the frame before it was
 * already past the guard.
 */
export class PressGuard {
  private wait = 0;
  private opensAt = 0;
  private settled = true;

  constructor(private readonly now: () => number = () => performance.now()) {}

  start(ms: number): void {
    this.wait = ms;
    this.opensAt = ms > 0 ? Infinity : 0;
    this.settled = ms <= 0;
  }

  /** Call exactly once per frame, whether or not anything was pressed. */
  frame(): boolean {
    if (this.opensAt === Infinity) this.opensAt = this.now() + this.wait;
    const accepts = this.settled;
    this.settled ||= this.now() >= this.opensAt;
    return accepts;
  }

  /** Browser events carry the moment they happened. */
  allows(event: Pick<Event, 'timeStamp'>): boolean {
    return event.timeStamp >= this.opensAt;
  }
}
