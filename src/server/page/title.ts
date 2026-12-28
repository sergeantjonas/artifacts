const MOST_CHARACTERS = 200;
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

/** What the page calls itself, or "Untitled". It stands near the start, or it does not count. */
export function titleOf(file: Buffer): string {
  // A drawing can have a title too, which is not that of the page.
  const [start = ''] = file
    .subarray(0, 65_536)
    .toString('utf8')
    .split(/<svg[\s>]/i, 1);
  const open = /<title(?:\s[^>]{0,200})?>/i.exec(start);
  if (!open) return 'Untitled';
  const rest = start.slice(open.index + open[0].length);
  const end = rest.search(/<\/title/i);
  const title = rest
    .slice(0, Math.max(end, 0))
    .replace(/&(?:#(\d{1,7})|#x([\da-f]{1,6})|(amp|lt|gt|quot|apos));/gi, decode)
    // Postgres refuses the character 0, and the others are nothing to look at.
    .replace(/[\p{Cc}\s]+/gu, ' ')
    .trim();
  return Array.from(title).slice(0, MOST_CHARACTERS).join('') || 'Untitled';
}

function decode(whole: string, decimal?: string, hex?: string, name?: string): string {
  if (name) return NAMED[name.toLowerCase()] ?? whole;
  const code = decimal ? Number(decimal) : Number.parseInt(hex ?? '', 16);
  const isCharacter = code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff);
  return isCharacter ? String.fromCodePoint(code) : whole;
}
