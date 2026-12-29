import { expect, test } from 'vitest';
import { titleOf } from '../src/contract/page.ts';
import { refuseOther } from '../src/server/page/check.ts';
import { standInFor, withStandIn } from '../src/server/page/in-front.ts';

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
  const of = { mark: 'made-up', isFromApp: true };
  const page = withStandIn(Buffer.from(before + after), of).toString();
  expect(page).toBe(before + standInFor(of) + after);
});

test.each([
  '<!doctype html><title>x</title>',
  '\ufeff<!-- saved --> <!-- twice -->\n<!DOCTYPE HTML>\n<html>',
  '<html lang="en">',
])('%j is a page', (page) => {
  expect(() => refuseOther(Buffer.from(page))).not.toThrow();
});

test.each([
  ['', 'empty'],
  [Buffer.from('89504e470d0a1a0a', 'hex'), 'not text in UTF-8'],
  [Buffer.from('\ufeff<!doctype html>', 'utf16le'), 'not text in UTF-8'],
  ["import React from 'react';", 'not an HTML page'],
  ['<div>a piece of a page</div>', 'not an HTML page'],
  ['<!---->'.repeat(9000), 'not an HTML page'],
])('%j is no page', (file, reason) => {
  expect(() => refuseOther(Buffer.from(file))).toThrow(reason);
});
