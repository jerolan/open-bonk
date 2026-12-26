type Frozen<T> = T extends object ? { readonly [K in keyof T]: Frozen<T[K]> } : T;

export function freeze<T>(value: T): Frozen<T> {
  if (typeof value === 'object' && value !== null) Object.values(Object.freeze(value)).forEach(freeze);
  return value as Frozen<T>;
}

/**
 * The official numbers of the game. A Run reads them through `run.balance`, so one Run can
 * play by other numbers without touching these or any other Run.
 */
export const OFFICIAL = freeze({
  progression: {
    /** Seconds until the first boss arrives. Nothing else in the Run depends on it. */
    bossTime: 20 * 60,
  },
});

/** Every number that a Run plays by. */
export type Balance = typeof OFFICIAL;
