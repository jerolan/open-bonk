/** A cursor over the bytes of one message. Reading past the end throws a RangeError. */
export class Packet {
  at = 0;
  readonly view: DataView;

  constructor(readonly buffer: ArrayBuffer) {
    this.view = new DataView(buffer);
  }
}

/** One kind of value: how it is written, and how it is read back. */
export interface Field<T> {
  write(p: Packet, value: T): void;
  read(p: Packet): T;
}

type Kind = 'Int8' | 'Uint8' | 'Int16' | 'Uint16' | 'Uint32' | 'Float32' | 'Float64';
const BYTES: Record<Kind, number> = { Int8: 1, Uint8: 1, Int16: 2, Uint16: 2, Uint32: 4, Float32: 4, Float64: 8 };
const RANGE: Partial<Record<Kind, [number, number]>> = { Int8: [-128, 127], Uint8: [0, 255], Int16: [-32768, 32767], Uint16: [0, 65535], Uint32: [0, 2 ** 32 - 1] };

/** Whole kinds keep `steps` steps per unit, and stop at their limits instead of wrapping around. */
const number = (kind: Kind, steps = 1): Field<number> => {
  const range = RANGE[kind];
  return {
    write(p, value) {
      const scaled = range ? Math.min(range[1], Math.max(range[0], Math.round(value * steps))) : value;
      p.view[`set${kind}`](p.at, scaled, true);
      p.at += BYTES[kind];
    },
    read(p) {
      const value = p.view[`get${kind}`](p.at, true);
      p.at += BYTES[kind];
      if (!Number.isFinite(value)) throw new RangeError('not a number');
      return value / steps;
    },
  };
};

export const i8 = number('Int8');
export const u8 = number('Uint8');
export const i16 = number('Int16');
export const u16 = number('Uint16');
export const u32 = number('Uint32');
export const f32 = number('Float32');
export const f64 = number('Float64');
/** Meters; the arena is smaller than its 128 on every side. */
export const meters = number('Int16', 256);
/** Up to a minute, in milliseconds. */
export const seconds = number('Uint16', 1000);
/** From 0 to 1. */
export const share = number('Uint16', 65535);
/** From -1 to 1. */
export const lean = number('Int16', 32767);

/** Refuses a message with anything outside of these limits. */
export const within = (field: Field<number>, least: number, most: number): Field<number> => ({
  write: field.write,
  read(p) {
    const value = field.read(p);
    if (value < least || value > most) throw new RangeError('out of limits');
    return value;
  },
});

export const bool: Field<boolean> = { write: (p, v) => u8.write(p, +v), read: (p) => u8.read(p) !== 0 };

const turn = number('Int16', 32767 / Math.PI);
export const angle: Field<number> = { write: (p, v) => turn.write(p, Math.atan2(Math.sin(v), Math.cos(v))), read: turn.read };

/** One of a few known names. Both sides run the same release, so the order is the same. */
export const oneOf = <T extends string>(names: readonly T[]): Field<T> => ({
  write(p, name) {
    u8.write(p, names.indexOf(name));
  },
  read(p) {
    const name = names[u8.read(p)];
    if (name === undefined) throw new RangeError('unknown name');
    return name;
  },
});

export const maybe = <T>(field: Field<T>): Field<T | null> => ({
  write(p, value) {
    bool.write(p, value !== null);
    if (value !== null) field.write(p, value);
  },
  read: (p) => (bool.read(p) ? field.read(p) : null),
});

/** Leaves out whatever is beyond `most`, and refuses a message that claims more. */
export const list = <T>(field: Field<T>, most: number): Field<readonly T[]> => ({
  write(p, values) {
    const count = Math.min(most, values.length);
    u16.write(p, count);
    for (let i = 0; i < count; i++) field.write(p, values[i]);
  },
  read(p) {
    const count = u16.read(p);
    if (count > most) throw new RangeError('list too long');
    return Array.from({ length: count }, () => field.read(p));
  },
});

type Fields = Record<string, Field<any>>;
export type Values<S extends Fields> = { [K in keyof S]: S[K] extends Field<infer T> ? T : never };

export const struct = <S extends Fields>(fields: S): Field<Values<S>> => {
  const all = Object.entries(fields);
  return {
    write(p, value) {
      for (const [name, field] of all) field.write(p, value[name]);
    },
    read(p) {
      const out: Record<string, unknown> = {};
      for (const [name, field] of all) out[name] = field.read(p);
      return out as Values<S>;
    },
  };
};

const scratch = new ArrayBuffer(65536);

export function pack<T>(field: Field<T>, value: T): Uint8Array<ArrayBuffer> {
  const p = new Packet(scratch);
  field.write(p, value);
  return new Uint8Array(scratch.slice(0, p.at));
}

/** Null for anything that is not exactly one such value. */
export function unpack<T>(field: Field<T>, data: ArrayBuffer): T | null {
  try {
    const p = new Packet(data);
    const value = field.read(p);
    return p.at === data.byteLength ? value : null;
  } catch {
    return null;
  }
}
