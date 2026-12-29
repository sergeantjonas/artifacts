import { Refusal } from '@vyoh/server';
import { whatIsWrong } from '../../contract/page.ts';

/**
 * Refuses a file that is no HTML page, for whoever sends it. The sandbox does not lean on
 * this: whatever is in a file, it goes out with the same header.
 */
export function refuseOther(file: Buffer): void {
  const wrong = whatIsWrong(file);
  if (wrong) throw new Refusal(400, wrong, [{ in: 'body', path: ['file'], message: wrong }]);
}
