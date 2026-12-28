import { readFileSync } from 'node:fs';

const script = readFileSync(new URL('./stand-in.js', import.meta.url), 'utf8');
export const STAND_IN = Buffer.from(`<script>${script}</script>`);

/**
 * Puts the stand-in for storage after the doctype and what may stand before it. A script
 * in front of the doctype would give the page the old rules for layout.
 */
export function withStandIn(file: Buffer): Buffer {
  // In Latin-1 one byte is one character, so a place in this text is a place in the file.
  const start = file.subarray(0, 65_536).toString('latin1');
  const before = /^(?:\xef\xbb\xbf)?(?:\s|<!--[\s\S]*?-->)*(?:<!doctype[^>]*>)?/i.exec(start);
  const place = before?.[0].length ?? 0;
  return Buffer.concat([file.subarray(0, place), STAND_IN, file.subarray(place)]);
}
