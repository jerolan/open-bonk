/**
 * Opt-in frame report for devices without a console (`?report`). It is written when
 * asked for, stays on the device, and can be copied or photographed.
 */
export class ReportPanel {
  private readonly root = document.createElement('section');

  constructor(write: () => string) {
    this.root.id = 'report';
    this.root.hidden = true;
    this.root.innerHTML = '<button class="btn" type="button">Frame report</button><div hidden><p role="status"></p><pre></pre><button class="btn" type="button">Close</button></div>';
    const [open, close] = this.root.querySelectorAll('button');
    const status = this.root.querySelector('p')!;
    const text = this.root.querySelector('pre')!;
    const sheet = this.root.querySelector('div')!;
    open.addEventListener('click', () => {
      open.blur();
      text.textContent = write();
      sheet.hidden = false;
      status.textContent = 'Copying…';
      // Without a secure page there is no clipboard at all.
      Promise.resolve(navigator.clipboard?.writeText(text.textContent) ?? Promise.reject()).then(
        () => (status.textContent = 'Copied. Paste it, or take a screenshot.'),
        () => (status.textContent = 'Could not copy. Take a screenshot instead.'),
      );
    });
    close.addEventListener('click', () => {
      close.blur();
      sheet.hidden = true;
    });
    // Under the rotate prompt, which covers everything.
    document.querySelector('#overlay')!.after(this.root);
  }

  /** Offered only while the Run waits. */
  offer(offered: boolean): void {
    this.root.hidden = !offered;
    if (!offered) this.root.querySelector('div')!.hidden = true;
  }
}
