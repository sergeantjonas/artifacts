import { from, pagesOf } from '@vyoh/server/query';
import { cameInListSchema, keysSchema } from '../contract/keys.ts';

// Apart from the pages of the keys, which only load when someone goes there.

export const keysQuery = from('/api/keys', keysSchema);

export const cameInQuery = (id: string) =>
  pagesOf(`/api/keys/${encodeURIComponent(id)}/versions`, cameInListSchema);
