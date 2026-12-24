import type { UpgradeId } from '../sim/types.ts';
import type { HatId } from '../unlocks.ts';

export type IconId = UpgradeId | HatId | 'sardine';

const INK: Record<string, string> = {
  k: '#1d1a2b',
  w: '#fff6dc',
  g: '#ffcf3f',
  o: '#ff9a3c',
  r: '#ff5a4e',
  l: '#7fdc52',
  d: '#3f9a3a',
  s: '#59d7ff',
  p: '#ff9bd0',
  b: '#a06a3c',
  v: '#b98cff',
};

/** Original 10x10 pixel art, one string per row. */
const ART: Record<IconId, string[]> = {
  sardine: ['..........', '..........', '....sss...', 's.sswwsss.', 'sssswwskss', '.sssssssss', 'ssswwwwsss', 's.sswwsss.', '....sss...', '..........'],
  party: ['....gg....', '....gg....', '....pp....', '...pssp...', '...ssss...', '..pppppp..', '..ssssss..', '.pppppppp.', '.ssssssss.', 'pppppppppp'],
  flower: ['...ww.....', '..wwww.ww.', '..wwwwwww.', '.wwwggwww.', 'wwwggggww.', 'wwwggggwww', '.wwwggwwww', '.wwwwwww..', '.ww.wwww..', '.....ww...'],
  wizard: ['......vv..', '.....vvvv.', '....vvv.v.', '....vvv...', '...vvgvv..', '...vgggv..', '..vvvgvvv.', '..gggggggg', 'vvvvvvvvvv', '.vvvvvvvv.'],
  crown: ['..........', '.r..rr..r.', '.g..gg..g.', '.gg.gg.gg.', '.gggggggg.', '.ggrggrgg.', '.gggggggg.', '.oooooooo.', '..........', '..........'],
  claws: ['.......w..', '..w...ww.w', '..w..ww.ww', '.ww..w..w.', '.w..ww.ww.', '.w..w..w..', 'ww.ww.ww..', 'w..w..w...', 'r..r..r...', '..........'],
  jabs: ['..........', 'ss.www....', '..wwwww...', 'sswpwpw.r.', '..wwwww...', 'ss.www....', '......www.', '.ss..wwwww', '.....wpwpw', '.ss...www.'],
  amulet: ['r........r', '.r......r.', '..r....r..', '...r..r...', '...gggg...', '..gwwggg..', '..gwggog..', '..ggggog..', '...goog...', '....gg....'],
  slam: ['....rr....', '....rr....', '..rrrrrr..', '...rrrr...', '....rr....', '..........', '.o.wwww.o.', 'oowwwwwwoo', 'bbbbbbbbbb', '.b.b..b.b.'],
  yarn: ['...pppp...', '..pwppwp..', '.pwppwppp.', '.ppwwpppw.', 'pppppppwpp', 'pwwwpwwppp', '.pppwppp..', '..ppppp..p', '........pp', '..pppppp..'],
  hairball: ['....b..b..', '.b.bbbb...', '..bboobb.b', 'bbobbbobb.', '.bobbbbob.', '..bbobobbb', '.b.bbbb...', '..........', '.llldllll.', 'lllllldlll'],
  tornado: ['sssssssss.', '.wwwwwwwss', '.ssssssso.', '..wwwwww..', 'o.sssss...', '...wwww...', '...sss.o..', '....ww....', '.o..ss....', '.....w....'],
  fortune: ['.r......r.', '.rr....rr.', '.rrrrrrrr.', 'rrkrrrrkrr', 'rrrrkkrrrr', '.rrrrrrrr.', '..gggggg..', '.ggkkkkgg.', '.gggkkggg.', '..gggggg..'],
  meteors: ['.......s.w', '..s...sv.s', '.....svw..', '...vvvvs..', '..vkkvv...', '.vkkkkv...', '.vkkkkv..s', '.vvkkvv...', '..vvvv..s.', 's.........'],
  tuna: ['..........', '..wwwwww..', '.wsssssww.', 'wssskssssw', '.wwwwwwww.', 'srrrrrrrrs', 'srwwrwwrrs', 'srrrrrrrrs', '.ssssssss.', '..........'],
  post: ['.bbbbbbbb.', '..bbbbbb..', '...owoo...', '...oowo...', '...owoo...', '...oowo...', '...owoo...', '...oooo...', '.bbbbbbbb.', 'bbbbbbbbbb'],
  bell: ['..rrrrrr..', '....gg....', '...gwgg...', '..gwgggg..', '..gwgggg..', '..gggggg..', '.gggggggg.', '.kkkkkkkk.', '....oo....', '..........'],
  springs: ['..pp..pp..', '..pp..pp..', '...pppp...', '..pppppp..', '...pppp...', '..ssssss..', '.ss.......', '..ssssss..', '.......ss.', '..ssssss..'],
  copycat: ['s....s....', 'ss..ss....', 'sssssso..o', 'sksskso.oo', 'ssssssoooo', '.ssssokook', '..ssoooooo', '....ooopoo', '.....oooo.', '..........'],
  catnip: ['....ll....', '...llll...', '.l.ldll.l.', 'lll.dl.lll', 'lddlddlddl', '.lldddll..', '...ddd....', '....d.....', '....d.....', '...dd.....'],
  paws: ['..ww..ww..', '..ww..ww..', 'ww.w..w.ww', 'ww......ww', '...pppp...', '..pppppp..', '.pppppppp.', '.pppppppp.', '..ppwwpp..', '..........'],
  zoomies: ['.....gg...', '....gg....', '...ggg....', '..gggggg..', '....ggg...', 's...gg....', '...gg...ss', 'ss.g......', '......sss.', '.sss......'],
  whiskers: ['..........', 'w........w', '.ww....ww.', '...w..w...', 'www.pp.www', '...pppp...', 'www.pp.www', '...w..w...', '.ww....ww.', 'w........w'],
  hiss: ['r........r', '.r.kkkk.r.', '..krrrrk..', '.kwrrrrwk.', '.krwrrwrk.', '.krrrrrrk.', '.kwrrrrwk.', '..krrrrk..', '.r.kkkk.r.', 'r........r'],
  snack: ['..........', '......ss.s', '...ssssss.', '..skssssss', '.sssssssss', '..ssssssss', '...ssssss.', '......ss.s', '..........', '..........'],
  boo: ['....vv....', '..vvvvvv..', '.vvwvvwvv.', '.vvkvvkvv.', '.vvvvvvvv.', '.vvvkkvvv.', '.vvvkkvvv.', '.vvvvvvvv.', '.vv.vv.vv.', '..........'],
  shiny: ['....w.....', '....g.....', '...ggg....', '.w.ggg.w..', 'gggggggggg', '..gggggg..', '..gggggg..', '.ggg..ggg.', '.g......g.', '..........'],
};

const cache = new Map<IconId, string>();

/** Markup for one icon. The name next to it carries the meaning. */
export function icon(id: IconId): string {
  let url = cache.get(id);
  if (!url) {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 10;
    const g = canvas.getContext('2d')!;
    ART[id].forEach((row, y) =>
      [...row].forEach((c, x) => {
        if (!INK[c]) return;
        g.fillStyle = INK[c];
        g.fillRect(x, y, 1, 1);
      }),
    );
    cache.set(id, (url = canvas.toDataURL()));
  }
  return `<img class="icon" src="${url}" alt="" />`;
}
