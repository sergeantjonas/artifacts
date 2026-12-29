import { readFileSync } from 'node:fs';
import { MOST_KEPT } from '../../contract/sandbox.ts';

export const STAND_IN = readFileSync(new URL('./stand-in.js', import.meta.url), 'utf8');

type Of = {
  /** What only the page of this artifact can read, the same for each of its versions. */
  mark: string;
  /** Whether the app itself fills the frame, and not an artifact that leads it here. */
  isFromApp: boolean;
};

export const standInFor = ({ mark, isFromApp }: Of) =>
  `<script data-mark="${mark}" data-most="${MOST_KEPT}"${isFromApp ? ' data-from-app' : ''}>${STAND_IN}</script>`;

/**
 * Puts the stand-in for storage after the doctype and what may stand before it. A script
 * in front of the doctype would give the page the old rules for layout.
 */
export function withStandIn(file: Buffer, of: Of): Buffer {
  // In Latin-1 one byte is one character, so a place in this text is a place in the file.
  const start = file.subarray(0, 65_536).toString('latin1');
  const before = /^(?:\xef\xbb\xbf)?(?:\s|<!--[\s\S]*?-->)*(?:<!doctype[^>]*>)?/i.exec(start);
  const place = before?.[0].length ?? 0;
  return Buffer.concat([
    file.subarray(0, place),
    Buffer.from(standInFor(of)),
    file.subarray(place),
  ]);
}
