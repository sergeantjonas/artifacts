import { expect, test } from 'vitest';
import { STAND_IN, withStandIn } from '../src/server/page/in-front.ts';
import { titleOf } from '../src/server/page/title.ts';

test.each([
  ['<title>Tides</title>', 'Tides'],
  ['<TITLE lang="en">\n  Tides,\n  explained </TITLE>', 'Tides, explained'],
  ['<title>5 &lt; 6 &amp;amp; &#8364; &#x1F30A;</title>', '5 < 6 &amp; € 🌊'],
  ['<title>a&#0;b &#xD800; &nbsp;</title>', 'a b &#xD800; &nbsp;'],
  [`<title>${'é'.repeat(300)}</title>`, 'é'.repeat(200)],
  ['<title></title>', 'Untitled'],
  ['<title>Never closed', 'Untitled'],
  ['<h1>None</h1>', 'Untitled'],
  ['<svg><title>Close</title></svg>', 'Untitled'],
])('the title in %j', (page, title) => {
  expect(titleOf(Buffer.from(page))).toBe(title);
});

test.each([
  ['<!doctype html>', '<p>x'],
  ['\ufeff<!-- saved --> \n<!DOCTYPE HTML>', '<html>'],
  ['', '<html lang="en">'],
  ['', 'no page at all'],
])('the stand-in for storage goes between %j and %j', (before, after) => {
  expect(withStandIn(Buffer.from(before + after)).toString()).toBe(before + STAND_IN + after);
});
