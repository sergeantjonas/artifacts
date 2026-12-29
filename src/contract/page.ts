import * as z from 'zod/mini';

// What the page checks before it sends a file, and the server again when it comes.

/** How much of a file is looked at, in bytes. */
export const START = 65_536;

const MOST_CHARACTERS = 200;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** One line of text that somebody types. Postgres refuses the character 0. */
export const lineSchema = (most: number, whenEmpty: string) =>
  z.string().check(
    z.trim(),
    z.minLength(1, whenEmpty),
    // As `titleOf()` counts them: an emoji is one, and `maxLength` would take it for two.
    z.refine(
      (text) => Array.from(text).length <= most,
      `This is too long: ${most} characters is the most.`,
    ),
    z.regex(/^\P{Cc}*$/u, 'This has a character in it that nobody can see.'),
  );

export const titleSchema = lineSchema(MOST_CHARACTERS, 'Give it a title.');

/** What is wrong with a file, when it is no HTML page. */
export function whatIsWrong(file: Uint8Array): string | undefined {
  if (file.length === 0) return 'This file is empty.';
  let text: string;
  try {
    // Takes out the mark that can stand at the start of a file in UTF-8.
    text = new TextDecoder('utf-8', { fatal: true }).decode(file);
  } catch {
    return 'This file is not text in UTF-8.';
  }
  // In two steps. As one expression, a row of comments could take it for ever.
  const page = text.slice(0, START).replace(/^(?:\s|<!--[\s\S]*?-->)+/, '');
  if (/^<(?:!doctype html|html)[\s>]/i.test(page)) return undefined;
  return 'This is not an HTML page: it does not start with <!doctype html>.';
}

/** What the page calls itself, or "Untitled". It stands near the start, or it does not count. */
export function titleOf(file: Uint8Array): string {
  // A drawing can have a title too, which is not that of the page.
  const [start = ''] = new TextDecoder().decode(file.subarray(0, START)).split(/<svg[\s>]/i, 1);
  const open = /<title(?:\s[^>]{0,200})?>/i.exec(start);
  if (!open) return UNTITLED;
  const rest = start.slice(open.index + open[0].length);
  const end = rest.search(/<\/title/i);
  const title = rest
    .slice(0, Math.max(end, 0))
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi, decode)
    // Postgres refuses the character 0, and the others are nothing to look at.
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim();
  return Array.from(title).slice(0, MOST_CHARACTERS).join('') || UNTITLED;
}

export const UNTITLED = 'Untitled';

function decode(whole: string, decimal?: string, hex?: string, name?: string): string {
  if (name) return NAMED[name.toLowerCase()] ?? whole;
  const code = decimal ? Number(decimal) : Number.parseInt(hex ?? '', 16);
  const isCharacter = code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
  return isCharacter ? String.fromCodePoint(code) : whole;
}
