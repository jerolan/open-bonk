import { describe, expect, it } from 'vitest';
import { freshSave, SAVE_KEY, SaveFile } from '../../src/save.ts';

/** A browser storage shared with the other sites of the same origin. */
function storage(initial: Record<string, string> = {}) {
  const all = new Map(Object.entries(initial));
  return {
    all,
    getItem: (key: string) => all.get(key) ?? null,
    setItem: (key: string, value: string) => void all.set(key, value),
  };
}
const open = (store: ReturnType<typeof storage>) => new SaveFile(() => store, freshSave());

describe('save', () => {
  it('brings everything back in the next visit', () => {
    const store = storage();
    open(store).update((data) => {
      data.settings.cameraSpeed = 1.5;
      data.settings.largeText = true;
      data.sardines = 12;
      data.unlocks.push('item:slam', 'hat:crown');
      data.modifiers.push('espresso');
      data.loadouts[1] = { cat: 'wallenna', item: 'slam', hat: 'crown' };
    });
    const { data, problem } = open(store);
    expect(problem).toBeNull();
    expect(data).toMatchObject({ sardines: 12, unlocks: ['item:slam', 'hat:crown'], modifiers: ['espresso'] });
    expect(data.settings).toMatchObject({ cameraSpeed: 1.5, largeText: true, cameraAssist: true });
    expect(data.loadouts).toEqual([
      { cat: 'taiga', item: null, hat: null },
      { cat: 'wallenna', item: 'slam', hat: 'crown' },
    ]);
  });

  it('opens a save from before there was a graphics setting, and keeps the choice afterwards', () => {
    const { quality: _, ...settings } = { ...freshSave().settings, invertY: true };
    const store = storage({ [SAVE_KEY]: JSON.stringify({ ...freshSave(), settings, sardines: 7 }) });
    const file = open(store);
    expect(file.problem).toBeNull();
    expect(file.data).toMatchObject({ sardines: 7, settings: { invertY: true, quality: 'auto' } });
    file.update((data) => (data.settings.quality = 'low'));
    expect(open(store).data.settings).toMatchObject({ invertY: true, quality: 'low' });
  });

  it('does not write anything until there is something to keep', () => {
    const store = storage();
    open(store);
    expect(store.all.size).toBe(0);
  });

  it.each(['', 'null', '[]', '{"version":1', '{"version":99,"sardines":5}', '"text"'])('starts over from an unreadable save but keeps a copy: %s', (text) => {
    const store = storage({ [SAVE_KEY]: text, 'another-game': 'untouched' });
    const file = open(store);
    expect(file.problem).toBe('unreadable');
    expect(file.data).toEqual(freshSave());
    expect([...store.all].filter(([key]) => key.startsWith(`${SAVE_KEY}.broken-`)).map(([, value]) => value)).toEqual([text]);
    expect(store.all.get('another-game')).toBe('untouched');
    expect(open(store).problem).toBeNull();
  });

  it('loses only the damaged values', () => {
    const store = storage({
      [SAVE_KEY]: JSON.stringify({
        ...freshSave(),
        settings: { cameraAssist: false, cameraSpeed: 'fast', invertY: true },
        sardines: 31,
        unlocks: ['item:amulet', 7],
        loadouts: [{ cat: 'dog', item: 'amulet', hat: null }],
      }),
    });
    const { data, problem } = open(store);
    expect(problem).toBe('unreadable');
    expect(data.settings).toMatchObject({ cameraAssist: false, cameraSpeed: 1, invertY: true });
    expect(data).toMatchObject({ sardines: 31, unlocks: ['item:amulet'] });
    expect(data.loadouts[0]).toEqual({ cat: 'taiga', item: 'amulet', hat: null });
  });

  it.each([-5, 1.5, null, '900'])('never accepts %s Sardines', (sardines) => {
    expect(open(storage({ [SAVE_KEY]: JSON.stringify({ ...freshSave(), sardines }) })).data.sardines).toBe(0);
  });

  it('takes off what was never unlocked', () => {
    const loadouts = [{ cat: 'kobe', item: 'slam', hat: 'crown' }];
    expect(open(storage({ [SAVE_KEY]: JSON.stringify({ ...freshSave(), loadouts }) })).data.loadouts[0]).toEqual({ cat: 'kobe', item: null, hat: null });
  });

  it('keeps Unlocks from a newer release', () => {
    const store = storage({ [SAVE_KEY]: JSON.stringify({ ...freshSave(), unlocks: ['hat:sombrero'] }) });
    open(store).update((data) => (data.sardines = 1));
    expect(open(store).data.unlocks).toEqual(['hat:sombrero']);
  });

  it('adds up what two open tabs earned', () => {
    const store = storage();
    const [one, two] = [open(store), open(store)];
    one.update((data) => (data.sardines += 10));
    two.update((data) => (data.sardines += 5));
    expect(open(store).data.sardines).toBe(15);
  });

  it('goes on in memory when the browser refuses storage', () => {
    const file = new SaveFile(() => {
      throw new DOMException('denied', 'SecurityError');
    }, freshSave());
    file.update((data) => (data.sardines += 4));
    file.update((data) => (data.sardines += 4));
    expect(file).toMatchObject({ problem: 'unavailable', data: { sardines: 8 } });
  });

  it('catches up after a failed write without undoing what another tab bought meanwhile', () => {
    const store = storage();
    const [one, two] = [open(store), open(store)];
    const { setItem } = store;
    store.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    one.update((data) => (data.sardines += 4));
    expect(one).toMatchObject({ problem: 'unavailable', data: { sardines: 4 } });
    store.setItem = setItem;
    two.update((data) => data.unlocks.push('hat:crown'));
    one.update((data) => (data.settings.invertY = true));
    expect(one.problem).toBeNull();
    expect(open(store).data).toMatchObject({ sardines: 4, unlocks: ['hat:crown'], settings: { invertY: true } });
  });

  it('copies a damaged save before replacing it, even if the copy failed the first time', () => {
    const store = storage({ [SAVE_KEY]: '{oops' });
    const { setItem } = store;
    store.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    const file = open(store);
    store.setItem = setItem;
    file.update((data) => (data.sardines = 3));
    expect([...store.all.values()]).toContain('{oops');
    expect(open(store).data.sardines).toBe(3);
  });

  it('leaves a damaged save alone when there is no room to copy it', () => {
    const store = storage({ [SAVE_KEY]: '{oops' });
    store.setItem = () => {
      throw new DOMException('full', 'QuotaExceededError');
    };
    expect(open(store).problem).toBe('unavailable');
    expect(store.all.get(SAVE_KEY)).toBe('{oops');
  });
});
