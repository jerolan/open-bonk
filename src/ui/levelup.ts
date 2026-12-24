import { KEYBOARD } from '../input/devices.ts';
import type { Controls } from '../input/controls.ts';
import { PressGuard } from '../input/press-guard.ts';
import type { PlayerSlots } from '../input/slots.ts';
import { EVOLUTIONS, INSTANTS, UPGRADES, WEAPONS } from '../sim/content.ts';
import type { Run } from '../sim/run.ts';
import type { Player } from '../sim/types.ts';
import { partnerOf, type Choice } from '../sim/upgrades.ts';
import { icon } from './icons.ts';

/** Buttons mashed during combat must not choose an Upgrade by accident. */
const GUARD_MS = 450;

const kindOf = ({ id, level }: Choice) => {
  if (id in EVOLUTIONS) return 'Evolution!';
  if (id in INSTANTS) return 'Right now';
  if (level > 1) return `Level ${level}`;
  return id in WEAPONS ? 'New Weapon' : 'New Passive';
};

/** Lets players find Evolutions by reading, without spoiling what they become. */
const pairing = (p: Player, { id }: Choice) => {
  const partner = partnerOf(p, id);
  return partner ? `<small class="pair">${icon(partner)} ${id in WEAPONS ? 'Can evolve with' : 'Helps evolve'} ${UPGRADES[partner].name}</small>` : '';
};

/**
 * The Upgrade choice. Each player has their own column and cursor, because the
 * browser only knows a single focused element.
 */
export class LevelUpLayer {
  private run?: Run;
  private slots?: PlayerSlots;
  private cursors: number[] = [];
  private guards: PressGuard[] = [];

  constructor(
    private readonly root: HTMLElement,
    private readonly onChoose: (player: number, index: number) => void,
  ) {
    root.addEventListener('click', (e) => {
      const card = (e.target as HTMLElement).closest<HTMLElement>('[data-pick]');
      if (!card) return;
      const [player, index] = card.dataset.pick!.split(':').map(Number);
      if (this.guards[player].allows(e) && this.mouseMayChooseFor(player)) this.onChoose(player, index);
    });
  }

  open(run: Run, slots: PlayerSlots): void {
    this.run = run;
    this.slots = slots;
    this.cursors = run.players.map(() => 0);
    this.guards = run.players.map(() => new PressGuard());
    for (const guard of this.guards) guard.start(GUARD_MS);
    this.refresh();
  }

  refresh(): void {
    const { run, slots } = this;
    if (!run || !slots) return;
    const width = 100 / run.players.length;
    this.root.innerHTML = `<div class="scrim light"></div>${run.offers
      .map((offer, i) => {
        const waiting = offer.picked >= 0;
        const lost = slots.owners[i] === null;
        const cards = offer.options
          .map(
            (c, n) => `<button class="btn card ${c.id in EVOLUTIONS ? 'evolution' : c.level === 1 && !(c.id in INSTANTS) ? 'new' : ''}" data-pick="${i}:${n}" ${waiting ? 'disabled' : ''} ${offer.picked === n ? 'data-picked' : ''}>
              ${icon(c.id)}<span><b>${UPGRADES[c.id].name}</b><em>${kindOf(c)}</em><small>${UPGRADES[c.id].levels[c.level - 1]}</small>${pairing(run.players[i], c)}</span></button>`,
          )
          .join('');
        const note = waiting ? 'Waiting for your partner...' : lost ? 'Press A or Enter on a free device to choose.' : 'Choose one';
        return `<section class="levelup p${i + 1}" style="left:${i * width}%;width:${width}%" role="dialog" aria-label="Level-up, player ${i + 1}">
          <h1 class="outlined">Level ${run.level}!</h1><p class="outlined" role="status">${note}</p><div class="stack">${cards}</div></section>`;
      })
      .join('')}`;
    this.highlight();
  }

  /** Call once per frame and player while the choice is open. */
  navigate(player: number, c: Controls): void {
    const accepts = this.guards[player]?.frame();
    const offer = this.run?.offers[player];
    if (!offer || offer.picked >= 0) return;
    const move = c.navY || c.navX;
    if (move) {
      const count = offer.options.length;
      this.cursors[player] = (this.cursors[player] + move + count) % count;
      this.highlight();
    }
    if (c.confirm && accepts) this.onChoose(player, this.cursors[player]);
  }

  private highlight(): void {
    this.run!.offers.forEach((offer, i) => {
      offer.options.forEach((_, n) => {
        const card = this.root.querySelector<HTMLElement>(`[data-pick="${i}:${n}"]`)!;
        const on = offer.picked < 0 && this.cursors[i] === n;
        card.classList.toggle('cursor', on);
        // Alone, real focus also tells assistive technology what is selected.
        if (on && this.run!.offers.length === 1) card.focus({ preventScroll: true });
      });
    });
  }

  /** The mouse belongs to the keyboard player, or stands in for a lost controller. */
  private mouseMayChooseFor(player: number): boolean {
    const owners = this.slots!.owners;
    return owners.length === 1 || owners[player] === KEYBOARD || owners[player] === null;
  }
}
