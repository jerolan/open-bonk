import { PLAYER_COLORS } from './render/renderer.ts';
import { ENEMIES } from './sim/content.ts';
import type { Run } from './sim/run.ts';
import type { HazardKind, UpgradeId } from './sim/types.ts';
import type { Stage } from './stage.ts';

const BLAST_COLORS: Partial<Record<UpgradeId, number>> = { slam: 0xffd9a0, springs: 0xffd9a0, meteors: 0x6a8bff, hairball: 0xb4e04a };

const BURST_COLORS: Record<HazardKind, number> = { spore: 0xc46bf0, stomp: 0xb98a56, dust: 0xa39db0 };

/** Shows and clears what happened since the last frame. */
export function present(active: Run, { renderer, hud }: Pick<Stage, 'renderer' | 'hud'>): void {
  for (const e of active.events) {
    switch (e.type) {
      case 'slash':
        renderer.effects.arc(e.x, e.y, e.z, e.angle, e.arc, e.reach, 0xffb347);
        break;
      case 'hit':
        renderer.effects.number(e.x, e.y, e.z, e.amount, e.crit);
        renderer.effects.burst(e.x, e.y, e.z, 4, 0xfff1a8, 4, 0.13);
        break;
      case 'kill':
        if (e.enemy === 'vacuum') {
          for (const color of [0xe8433a, 0xffd23e, 0xc9b48a]) renderer.effects.burst(e.x, e.y + 2, e.z, 70, color, 16, 0.5);
          active.players.forEach((p) => renderer.addShake(p.id, 0.5));
        } else renderer.effects.burst(e.x, e.y + 0.7, e.z, e.enemy === 'bear' ? 30 : 12, ENEMIES[e.enemy].color, 6, 0.24);
        break;
      case 'wave':
        hud.warn(e.what);
        if (e.what === 'boss-soon' || e.what === 'boss') active.players.forEach((p) => renderer.addShake(p.id, 0.4));
        break;
      case 'burst':
        renderer.effects.arc(e.x, e.y + 0.3, e.z, 0, Math.PI * 2, e.reach, BURST_COLORS[e.kind], 0.35, 0.5);
        renderer.effects.burst(e.x, e.y + 0.3, e.z, e.kind === 'stomp' ? 22 : 10, BURST_COLORS[e.kind], 7, 0.28);
        for (const p of active.players) if (Math.hypot(p.x - e.x, p.z - e.z) < 12) renderer.addShake(p.id, 0.1);
        break;
      case 'pickup':
        renderer.effects.burst(e.x, e.y, e.z, 3, 0x8ff0ff, 2.5, 0.09);
        break;
      case 'hurt':
        hud.hurt(e.player);
        renderer.addShake(e.player, 0.35);
        break;
      case 'dodge': {
        const p = active.players[e.player];
        renderer.effects.burst(p.x, p.y + 0.3, p.z, 8, 0xffffff, 3, 0.2);
        break;
      }
      case 'revived': {
        const p = active.players[e.player];
        renderer.effects.burst(p.x, p.y + 0.6, p.z, 24, PLAYER_COLORS[e.player], 7, 0.24);
        break;
      }
      case 'blast':
        renderer.effects.arc(e.x, e.y, e.z, 0, Math.PI * 2, e.reach, BLAST_COLORS[e.source] ?? 0xff9bd0, 0.4, 0.35);
        if (e.source === 'slam' || e.source === 'springs') {
          renderer.effects.burst(e.x, e.y, e.z, 12, 0xb98a56, 6, 0.26);
          renderer.addShake(e.player, 0.12);
        } else if (e.source === 'meteors' || e.source === 'hairball') {
          renderer.effects.burst(e.x, e.y, e.z, 8, BLAST_COLORS[e.source]!, 7, 0.24);
        }
        break;
      case 'evolved': {
        const p = active.players[e.player];
        renderer.effects.burst(p.x, p.y + 1, p.z, 60, 0xffcf3f, 12, 0.3);
        renderer.effects.arc(p.x, p.y + 0.5, p.z, 0, Math.PI * 2, 9, 0xffcf3f, 0.7, 0.4);
        hud.evolved(e.player, e.id);
        break;
      }
      case 'discovery':
        hud.announce(e.what);
        renderer.effects.burst(e.x, e.y + 1, e.z, 34, e.what === 'gong' ? 0xff6a5a : 0xffcf3f, 9, 0.24);
        if (e.what === 'gong') {
          renderer.effects.arc(e.x, e.y + 0.6, e.z, 0, Math.PI * 2, 12, 0xff6a5a, 0.6, 0.35);
          renderer.addShake(e.player, 0.3);
        }
        break;
      case 'reward':
        hud.reward(e.player, e.item, e.stacks, active.balance);
        break;
      case 'levelup':
        for (const p of active.players) renderer.effects.burst(p.x, p.y + 1, p.z, 26, 0xffcf3f, 8, 0.2);
        break;
      case 'jump':
      case 'downed':
        break;
    }
  }
  active.events.length = 0;
}
