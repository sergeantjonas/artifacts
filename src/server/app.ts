import { type AppOptions, createServer, type Server } from '@vyoh/server';
import { openDatabase } from '@vyoh/server/database';
import { en } from 'zod/locales';
import * as z from 'zod/mini';
import pkg from '../../package.json' with { type: 'json' };
import { artifactPage } from './artifact-page.ts';
import { artifacts } from './artifacts.ts';
import { catchUpFirst } from './catch-up.ts';
import * as schema from './db/schema.ts';
import { guardOwnPages } from './policy.ts';

// zod/mini has no texts of its own: without these, a refused request only
// hears "Invalid input".
z.config(en());

export function buildApp(options: AppOptions = {}): Server {
  const app = createServer({
    name: pkg.name,
    toJsonSchema: (schema) => z.toJSONSchema(schema, { io: 'input' }),
    ...options,
  });
  const db = openDatabase(app, schema);
  guardOwnPages(app);
  app.register(
    async (api) => {
      catchUpFirst(api, db);
      api.register(artifacts(db));
      api.register(artifactPage(db));
    },
    { prefix: '/api' },
  );
  return app;
}
