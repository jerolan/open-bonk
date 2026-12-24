import { CHARACTERS } from '../sim/content.ts';
import type { Run } from '../sim/run.ts';
import { clock } from './menu.ts';

interface PlayerPanel {
  hp: HTMLElement;
  hpText: HTMLElement;
  dodge: HTMLElement;
  hurt: HTMLElement;
  hurtLevel: number;
}

/** In-game readouts. Builds DOM once per Run and then only touches what changed. */
export class Hud {
  private panels: PlayerPanel[] = [];
  private clockText?: HTMLElement;
  private tallyText?: HTMLElement;
  private hint?: HTMLElement;

  constructor(private readonly root: HTMLElement) {}

  build(run: Run): void {
    const width = 100 / run.players.length;
    this.root.innerHTML =
      run.players
        .map(
          (p, i) => `
      <section class="view" style="left:${i * width}%;width:${width}%" aria-label="Player ${i + 1}">
        <div class="hurt"></div>
        <div class="vitals outlined">
          <b>${CHARACTERS[p.character].name}</b>
          <div class="bar"><i data-hp></i><span data-hp-text></span></div>
          <div class="bar dodge" title="Dodge"><i data-dodge></i></div>
        </div>
      </section>`,
        )
        .join('') +
      `<div class="clock outlined"><span data-clock>0:00</span><small data-tally></small></div>
       <div class="hint outlined" data-hint>Your claws attack on their own. Keep moving!</div>`;
    const views = [...this.root.querySelectorAll<HTMLElement>('.view')];
    this.panels = views.map((view) => ({
      hp: view.querySelector('[data-hp]')!,
      hpText: view.querySelector('[data-hp-text]')!,
      dodge: view.querySelector('[data-dodge]')!,
      hurt: view.querySelector('.hurt')!,
      hurtLevel: 0,
    }));
    this.clockText = this.root.querySelector<HTMLElement>('[data-clock]')!;
    this.tallyText = this.root.querySelector<HTMLElement>('[data-tally]')!;
    this.hint = this.root.querySelector<HTMLElement>('[data-hint]')!;
  }

  clear(): void {
    this.root.innerHTML = '';
    this.panels = [];
  }

  hurt(player: number): void {
    const panel = this.panels[player];
    if (panel) panel.hurtLevel = 1;
  }

  update(run: Run, dt: number): void {
    if (!this.panels.length) return;
    setText(this.clockText!, clock(run.time));
    setText(this.tallyText!, `${run.kills} bonked · ${run.xp} XP`);
    this.hint!.style.opacity = run.time > 7 ? '0' : '1';
    run.players.forEach((p, i) => {
      const panel = this.panels[i];
      panel.hp.style.transform = `scaleX(${p.hp / p.stats.maxHp})`;
      setText(panel.hpText, `${Math.ceil(p.hp)} / ${Math.round(p.stats.maxHp)}`);
      panel.dodge.style.transform = `scaleX(${1 - Math.min(1, p.dodgeCooldown / 1.3)})`;
      panel.hurtLevel = Math.max(0, panel.hurtLevel - dt * 2.5);
      const danger = p.hp < p.stats.maxHp * 0.3 ? 0.35 : 0;
      panel.hurt.style.opacity = String(Math.max(danger, panel.hurtLevel * 0.7));
    });
  }
}

export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
