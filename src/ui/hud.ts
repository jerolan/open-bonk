import { CHARACTERS, UPGRADES } from '../sim/content.ts';
import type { ViewAngles } from '../render/renderer.ts';
import { REVIVE_RANGE, type Run } from '../sim/run.ts';
import type { Player, UpgradeId } from '../sim/types.ts';
import { icon } from './icons.ts';
import { clock } from './menu.ts';

interface PlayerPanel {
  hp: HTMLElement;
  hpText: HTMLElement;
  dodge: HTMLElement;
  hurt: HTMLElement;
  hurtLevel: number;
  partner: HTMLElement | null;
  downed: HTMLElement;
  revival: HTMLElement;
  build: HTMLElement;
  /** Build currently shown, so the icons are only rebuilt when it changes. */
  shown: string;
}

/** In-game readouts. Builds DOM once per Run and then only touches what changed. */
export class Hud {
  private panels: PlayerPanel[] = [];
  private clockText?: HTMLElement;
  private tallyText?: HTMLElement;
  private hint?: HTMLElement;
  private levelText?: HTMLElement;
  private experience?: HTMLElement;

  constructor(private readonly root: HTMLElement) {}

  build(run: Run): void {
    const width = 100 / run.players.length;
    this.root.innerHTML =
      run.players
        .map(
          (p, i) => `
      <section class="view p${i + 1}" style="left:${i * width}%;width:${width}%" aria-label="Player ${i + 1}">
        <div class="hurt"></div>
        ${run.players.length > 1 ? '<div class="partner outlined" data-partner><i>▲</i><span></span></div>' : ''}
        <div class="downed outlined" data-downed hidden>Downed!<small>Your partner can revive you by standing close.</small><div class="bar"><i data-revival></i></div></div>
        <div class="vitals outlined">
          <ul class="build" data-build aria-label="Build"></ul>
          <b>${CHARACTERS[p.character].name}</b>
          <div class="bar"><i data-hp></i><span data-hp-text></span></div>
          <div class="bar dodge" title="Dodge"><i data-dodge></i></div>
        </div>
      </section>`,
        )
        .join('') +
      `<div class="experience" role="img" aria-label="Experience"><i data-experience></i><b class="outlined" data-level></b></div>
       <div class="clock outlined"><span data-clock>0:00</span><small data-tally></small></div>
       <div class="hint outlined" data-hint>Attacks are automatic. Keep moving!</div>`;
    const views = [...this.root.querySelectorAll<HTMLElement>('.view')];
    this.panels = views.map((view) => ({
      hp: view.querySelector('[data-hp]')!,
      hpText: view.querySelector('[data-hp-text]')!,
      dodge: view.querySelector('[data-dodge]')!,
      hurt: view.querySelector('.hurt')!,
      hurtLevel: 0,
      partner: view.querySelector('[data-partner]'),
      downed: view.querySelector('[data-downed]')!,
      revival: view.querySelector('[data-revival]')!,
      build: view.querySelector('[data-build]')!,
      shown: '',
    }));
    this.clockText = this.root.querySelector<HTMLElement>('[data-clock]')!;
    this.tallyText = this.root.querySelector<HTMLElement>('[data-tally]')!;
    this.hint = this.root.querySelector<HTMLElement>('[data-hint]')!;
    this.levelText = this.root.querySelector<HTMLElement>('[data-level]')!;
    this.experience = this.root.querySelector<HTMLElement>('[data-experience]')!;
  }

  clear(): void {
    this.root.innerHTML = '';
    this.panels = [];
  }

  /** Shows where the partner is, and what to do when they are Downed. */
  private pointToPartner(el: HTMLElement, run: Run, index: number, yaw: number): void {
    const me = run.players[index];
    const partner = run.players[1 - index];
    const dx = partner.x - me.x;
    const dz = partner.z - me.z;
    const distance = Math.hypot(dx, dz);
    const name = `P${partner.id + 1}`;
    const help = distance <= REVIVE_RANGE ? `Reviving ${name}: ${Math.round(partner.revival * 100)}%` : `Revive ${name}! ${Math.round(distance)} m`;
    setText(el.querySelector('span')!, partner.downed ? help : `${name} ${Math.round(distance)} m`);
    el.classList.toggle('urgent', partner.downed);
    el.querySelector('i')!.style.transform = `rotate(${yaw - Math.atan2(dx, dz)}rad)`;
  }

  private showBuild(panel: PlayerPanel, p: Player): void {
    const items = [...p.weapons.map((w) => [w.id, w.level] as const), ...(Object.entries(p.passives) as [UpgradeId, number][])];
    const key = items.join();
    if (key === panel.shown) return;
    panel.shown = key;
    panel.build.innerHTML = items.map(([id, level]) => `<li title="${UPGRADES[id].name}">${icon(id)}<b>${level}</b></li>`).join('');
  }

  hurt(player: number): void {
    const panel = this.panels[player];
    if (panel) panel.hurtLevel = 1;
  }

  update(run: Run, views: readonly ViewAngles[], dt: number): void {
    if (!this.panels.length) return;
    setText(this.clockText!, clock(run.time));
    setText(this.tallyText!, `${run.kills} bonked`);
    setText(this.levelText!, `Level ${run.level}`);
    this.experience!.style.transform = `scaleX(${Math.min(1, run.progress / run.experienceNeeded)})`;
    this.hint!.style.opacity = run.time > 7 ? '0' : '1';
    run.players.forEach((p, i) => {
      const panel = this.panels[i];
      panel.hp.style.transform = `scaleX(${p.hp / p.stats.maxHp})`;
      setText(panel.hpText, `${Math.ceil(p.hp)} / ${Math.round(p.stats.maxHp)}`);
      panel.dodge.style.transform = `scaleX(${1 - Math.min(1, p.dodgeCooldown / p.stats.dodgeCooldown)})`;
      panel.hurtLevel = Math.max(0, panel.hurtLevel - dt * 2.5);
      panel.downed.hidden = !p.downed || run.phase !== 'active';
      panel.revival.style.transform = `scaleX(${p.revival})`;
      this.showBuild(panel, p);
      if (panel.partner) this.pointToPartner(panel.partner, run, i, views[i].yaw);
      const danger = p.hp < p.stats.maxHp * 0.3 ? 0.35 : 0;
      panel.hurt.style.opacity = String(Math.max(danger, panel.hurtLevel * 0.7));
    });
  }
}

export function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
