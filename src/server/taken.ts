import { Refusal } from '@vyoh/server';

/**
 * Two folders cannot have the same name. The index says so, also for two at once and for one
 * that comes back. Another index can say the same of something else.
 */
export async function refuseTaken<Rows>(
  query: PromiseLike<Rows>,
  index = 'folders_name',
  message = 'There is a folder with this name already.',
): Promise<Rows> {
  try {
    return await query;
  } catch (error) {
    const cause = Object(error instanceof Error ? error.cause : undefined);
    if (cause.code !== '23505' || cause.constraint !== index) throw error;
    const issues =
      index === 'folders_name' ? [{ in: 'body', path: ['name'], message } as const] : [];
    throw new Refusal(409, message, issues);
  }
}
