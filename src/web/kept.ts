import { MOST_KEPT } from '../contract/sandbox.ts';

// What an artifact keeps in `localStorage`. In its sandbox it has none, so the app keeps it,
// in this browser only. Each item has the id of its artifact before its key. That is the id
// that the app made the frame for, and never one that the artifact names.
const placeOf = (id: string) => `artifact:${id.toLowerCase()}:`;

const keysOf = (id: string) =>
  Object.keys(localStorage).filter((key) => key.startsWith(placeOf(id)));

/** As `stand-in.js` counts it: an item takes 50 more, for its place. */
const sizeOf = (key: string, value: string | null) =>
  value === null ? 0 : 50 + key.length + value.length;

function sizeOfAll(id: string): number {
  const { length } = placeOf(id);
  return keysOf(id).reduce(
    (sum, key) => sum + sizeOf(key.slice(length), localStorage.getItem(key)),
    0,
  );
}

/** The name for the frame, in which `stand-in.js` finds what is kept. */
export function nameFor(id: string): string {
  const { length } = placeOf(id);
  try {
    const items = keysOf(id).map((key) => [key.slice(length), localStorage.getItem(key) ?? '']);
    return JSON.stringify({ items });
  } catch {
    // A browser can refuse all storage. The artifact then has it in memory only.
    return '';
  }
}

/**
 * Keeps what the artifact says that changed, item by item, so that two tabs do not write over
 * each other. False when there is no room for all of it.
 */
export function keep(id: string, message: unknown): boolean {
  const changes = readChanges(message);
  const place = placeOf(id);
  try {
    let hadRoom = true;
    /** Of all that is kept. Reading it takes time, so only for what makes it more. */
    let size: number | undefined;
    for (const [key, value] of changes) {
      const more = sizeOf(key, value) - sizeOf(key, localStorage.getItem(place + key));
      if (more > 0) {
        size ??= sizeOfAll(id);
        if (size + more > MOST_KEPT) {
          hadRoom = false;
          continue;
        }
      }
      if (value === null) localStorage.removeItem(place + key);
      else localStorage.setItem(place + key, value);
      if (size !== undefined) size += more;
    }
    return hadRoom;
  } catch {
    return false;
  }
}

/** For an artifact that is gone for good. */
export function forget(id: string): void {
  try {
    for (const key of keysOf(id)) localStorage.removeItem(key);
  } catch {
    // Then nothing was kept either.
  }
}

/** An artifact can send anything, and its own messages come here too. */
function readChanges(message: unknown): [string, string | null][] {
  const kept: unknown = Object(message).kept;
  return Array.isArray(kept) && kept.every(isChange) ? kept : [];
}

const isChange = (one: unknown) =>
  Array.isArray(one) &&
  typeof one[0] === 'string' &&
  (one[1] === null || typeof one[1] === 'string');
