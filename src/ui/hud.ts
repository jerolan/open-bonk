import { KEYBOARD, TOUCH, type DeviceId } from '../input/devices.ts';
import type { Balance } from '../sim/balance.ts';
import { LOOT, type LootItem } from '../sim/loot.ts';
import { CHARACTERS, ENEMIES, EVOLUTIONS, UPGRADES } from '../sim/content.ts';
import { CUSHION_RADIUS, GONG_REWARD_NAME, type Discovery } from '../sim/discoveries.ts';
import type { ViewAngles } from '../render/renderer.ts';
import { REVIVE_RANGE, type Run } from '../sim/run.ts';
import type { DiscoveryMoment, EvolutionId, Player, UpgradeId, WaveMoment } from '../sim/types.ts';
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
  finder: HTMLElement;
  offer: HTMLElement;
  toasts: HTMLElement;
  /** Build currently shown, so the icons are only rebuilt when it changes. */
  shown: string;
}

const TOAST_SECONDS = 4.5;

const MOMENTS: Record<DiscoveryMoment, [string, string]> = {
  chest: ['Chest!', 'Something for everyone.'],
  gong: ['Dinner gong!', 'Beat the pack for better Chest odds.'],
  'pack-beaten': ['Pack beaten!', GONG_REWARD_NAME],
  nap: ['Perfect nap!', 'Everyone standing is fully healed.'],
};

const WAVES: Record<WaveMoment, [string, string]> = {
  bunnies: ['Turbo Bunnies!', 'They blink red, then charge in a straight line.'],
  toadstools: ['Rude Toadstools!', 'Leave the red circles before the spores land.'],
  bears: ['Hug Bears!', 'Outrun the stomp, or jump right over it.'],
  stampede: ['Stampede!', 'Here comes everyone at once.'],
  siege: ['Siege!', 'The big ones brought friends.'],
  'boss-soon': ['The ground is humming...', 'Something large was just plugged in.'],
  boss: ['Suck-o-Tron 9000!', 'Unplug it for good to win the Run.'],
};

/** In-game readouts. Builds DOM once per Run and then only touches what changed. */
export class Hud {
  private panels: PlayerPanel[] = [];
  /** The players on this device, one per panel. */
  private seats: readonly number[] = [];
  private clockText?: HTMLElement;
  private tallyText?: HTMLElement;
  private hint?: HTMLElement;
  private levelText?: HTMLElement;
  private experience?: HTMLElement;
  private boss?: HTMLElement;

  constructor(private readonly root: HTMLElement) {}

  build(run: Run, seats: readonly number[]): void {
    this.seats = seats;
    const width = 100 / seats.length;
    this.root.innerHTML =
      seats
        .map((player) => run.players[player])
        .map(
          (p, i) => `
      <section class="view p${p.id + 1}" style="left:${i * width}%;width:${width}%" aria-label="Player ${p.id + 1}">
        <div class="hurt"></div>
        <div class="finder outlined" data-finder><i>▲</i><span></span></div>
        <div class="offer" hidden></div>
        <div class="toasts" data-toasts role="status"></div>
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
       <div class="boss outlined" data-boss hidden><b>${ENEMIES.vacuum.name}</b><div class="bar"><i></i></div></div>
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
      offer: view.querySelector('.offer')!,
      finder: view.querySelector('[data-finder]')!,
      toasts: view.querySelector('[data-toasts]')!,
      shown: '',
    }));
    this.clockText = this.root.querySelector<HTMLElement>('[data-clock]')!;
    this.tallyText = this.root.querySelector<HTMLElement>('[data-tally]')!;
    this.hint = this.root.querySelector<HTMLElement>('[data-hint]')!;
    this.levelText = this.root.querySelector<HTMLElement>('[data-level]')!;
    this.boss = this.root.querySelector<HTMLElement>('[data-boss]')!;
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

  /** Points at the boss, or at the closest thing worth visiting, or reports on the one in progress. */
  private pointToDiscovery(el: HTMLElement, run: Run, p: Player, yaw: number): void {
    const { boss } = run;
    el.classList.toggle('urgent', !!boss);
    if (boss) {
      el.hidden = p.downed;
      setText(el.querySelector('span')!, `${ENEMIES.vacuum.name} ${Math.round(Math.hypot(boss.x - p.x, boss.z - p.z))} m`);
      el.querySelector('i')!.style.transform = `rotate(${yaw - Math.atan2(boss.x - p.x, boss.z - p.z)}rad)`;
      return;
    }
    let best: Discovery | undefined;
    let distance = Infinity;
    for (const d of run.discoveries.list) {
      const away = Math.hypot(d.x - p.x, d.z - p.z);
      if (d.done || away >= distance) continue;
      best = d;
      distance = away;
    }
    el.hidden = !best || p.downed;
    if (!best) return;
    const name = { chest: best.chest?.fromGong ? GONG_REWARD_NAME : best.chest?.name, gong: 'Dinner gong', cushion: 'Nap cushion' }[best.kind];
    let text = `${name} ${Math.round(distance)} m`;
    if (best.pack > 0) text = `Pack: ${best.pack} left`;
    else if (best.kind === 'cushion' && distance <= CUSHION_RADIUS) text = `Napping: ${Math.round(best.progress * 100)}%`;
    setText(el.querySelector('span')!, text);
    el.querySelector('i')!.style.transform = `rotate(${yaw - Math.atan2(best.x - p.x, best.z - p.z)}rad)`;
  }

  /** Tells every player what just happened in the shared world. */
  announce(what: DiscoveryMoment): void {
    const [title, text] = MOMENTS[what];
    for (const player of this.seats) this.toast(player, `<span><b>${title}</b>${text}</span>`);
  }

  /** Warns everyone about what is coming. */
  warn(what: WaveMoment): void {
    const [title, text] = WAVES[what];
    for (const player of this.seats) this.toast(player, `<span><b>${title}</b>${text}</span>`, 'warning');
  }

  reward(player: number, item: LootItem, stacks: number, { loot }: Balance): void {
    const mark = { Common: '◇', Rare: '◆', Epic: '✦', Legendary: '★' }[item.rarity];
    this.toast(player, `<span><b>${mark} ${item.rarity} · ${item.name} ×${stacks}</b>${item.effect(loot)}</span>`, 'loot');
  }

  evolved(player: number, id: EvolutionId): void {
    this.toast(player, `${icon(id)}<span><b>Evolved: ${EVOLUTIONS[id].name}!</b>${EVOLUTIONS[id].levels[0]}</span>`);
  }

  private toast(player: number, html: string, kind = ''): void {
    const root = this.panels[this.seats.indexOf(player)]?.toasts;
    if (!root) return;
    const el = document.createElement('div');
    el.className = `toast ${kind}`;
    el.innerHTML = html;
    el.dataset.left = String(TOAST_SECONDS);
    root.append(el);
    while (root.children.length > 3) (root.querySelector('.toast:not(.warning):not(.loot)') ?? root.querySelector('.toast:not(.warning)') ?? root.firstElementChild)!.remove();
  }

  private showBuild(panel: PlayerPanel, p: Player): void {
    const items = [...p.weapons.map((w) => (w.evolution ? ([w.evolution, 0] as const) : ([w.id, w.level] as const))), ...(Object.entries(p.passives) as [UpgradeId, number][])];
    const key = items.join() + Object.entries(p.loot).join();
    if (key === panel.shown) return;
    panel.shown = key;
    panel.build.innerHTML = items.map(([id, level]) => `<li title="${UPGRADES[id].name}" ${level ? '' : 'class="evolved"'}>${icon(id)}${level ? `<b>${level}</b>` : ''}</li>`).join('');
    const owned = LOOT.filter((item) => p.loot[item.id]);
    if (owned.length) {
      const summary = document.createElement('li');
      summary.className = 'loot-count';
      summary.textContent = `Loot ${owned.length}`;
      panel.build.append(summary);
    }
  }

  hurt(player: number): void {
    const panel = this.panels[this.seats.indexOf(player)];
    if (panel) panel.hurtLevel = 1;
  }

  update(run: Run, views: readonly ViewAngles[], dt: number, owners: readonly (DeviceId | null)[], firstOffer: ReturnType<Run['discoveries']['offer']>): void {
    if (!this.panels.length) return;
    setText(this.clockText!, clock(run.time));
    setText(this.tallyText!, `${run.kills} bonked${owners[0] === TOUCH ? '\n' : ' · '}Run Currency: ${run.currency}`);
    setText(this.levelText!, `Level ${run.level}`);
    this.experience!.style.transform = `scaleX(${Math.min(1, run.progress / run.experienceNeeded)})`;
    const { boss } = run;
    this.boss!.hidden = !boss;
    if (boss) this.boss!.querySelector('i')!.style.transform = `scaleX(${Math.max(0, boss.hp / boss.maxHp)})`;
    this.root.classList.toggle('fighting', !!boss);
    this.hint!.style.opacity = run.time > 7 ? '0' : '1';
    this.seats.forEach((player, i) => {
      const p = run.players[player];
      const panel = this.panels[i];
      panel.hp.style.transform = `scaleX(${p.hp / p.stats.maxHp})`;
      setText(panel.hpText, `${Math.ceil(p.hp)} / ${Math.round(p.stats.maxHp)}`);
      panel.dodge.style.transform = `scaleX(${1 - Math.min(1, p.dodgeCooldown / p.stats.dodgeCooldown)})`;
      panel.hurtLevel = Math.max(0, panel.hurtLevel - dt * 2.5);
      panel.downed.hidden = !p.downed || run.phase !== 'active';
      panel.revival.style.transform = `scaleX(${p.revival})`;
      this.showBuild(panel, p);
      const offer = i === 0 ? firstOffer : run.discoveries.offer(p);
      panel.offer.hidden = !offer;
      if (offer) {
        panel.finder.hidden = true;
        const key = owners[i] === KEYBOARD ? 'F · ' : owners[i] === TOUCH ? '' : 'Y · ';
        setText(panel.offer, `${key}Buy ${offer.name} ·${offer.name !== 'Random Chest' ? '\n' : ' '}${offer.price}${offer.reason ? ` — ${offer.reason}` : ''}`);
      } else this.pointToDiscovery(panel.finder, run, p, views[i].yaw);
      for (const el of [...panel.toasts.children] as HTMLElement[]) {
        // Reading time stops with the world.
        const left = Number(el.dataset.left) - (run.phase === 'active' ? dt : 0);
        el.dataset.left = String(left);
        if (left <= 0) el.remove();
      }
      if (panel.partner) this.pointToPartner(panel.partner, run, player, views[i].yaw);
      const danger = p.hp < p.stats.maxHp * 0.3 ? 0.35 : 0;
      panel.hurt.style.opacity = String(Math.max(danger, panel.hurtLevel * 0.7));
    });
  }
}

function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}
