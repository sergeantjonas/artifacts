import { Refused } from '@vyoh/server/page';

/** What stands below each list here. */
export const LIST_TEXTS = {
  more: 'Show more',
  loading: 'Asking the server…',
  again: 'Try again',
  failed: (error: unknown) =>
    error instanceof Refused
      ? error.message
      : 'The server did not answer. It may be restarting. Trying again usually helps.',
  added: (count: number, total: number) => `${count} more, ${total} in all`,
};
