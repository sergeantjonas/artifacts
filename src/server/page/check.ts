import { Refusal } from '@vyoh/server';

/**
 * Refuses a file that is no HTML page, for whoever sends it. The sandbox does not lean on
 * this: whatever is in a file, it goes out with the same header.
 */
export function refuseOther(file: Buffer): void {
  const wrong = whatIsWrong(file);
  if (wrong) throw new Refusal(400, wrong, [{ in: 'body', path: ['file'], message: wrong }]);
}

function whatIsWrong(file: Buffer): string | undefined {
  if (file.length === 0) return 'This file is empty.';
  let text: string;
  try {
    // Takes out the mark that can stand at the start of a file in UTF-8.
    text = new TextDecoder('utf-8', { fatal: true }).decode(file);
  } catch {
    return 'This file is not text in UTF-8.';
  }
  // In two steps. As one expression, a row of comments could take it for ever.
  const page = text.slice(0, 65_536).replace(/^(?:\s|<!--[\s\S]*?-->)+/, '');
  if (/^<(?:!doctype html|html)[\s>]/i.test(page)) return undefined;
  return 'This is not an HTML page: it does not start with <!doctype html>.';
}
