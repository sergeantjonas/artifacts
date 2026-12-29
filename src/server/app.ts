import { type AppOptions, createServer, type Server } from '@vyoh/server';
import { openDatabase } from '@vyoh/server/database';
import { en } from 'zod/locales';
import * as z from 'zod/mini';
import pkg from '../../package.json' with { type: 'json' };
import { artifactPage } from './artifact-page.ts';
import { artifacts } from './artifacts.ts';
import * as schema from './db/schema.ts';
import { foldersRoutes } from './folders.ts';
import { overview } from './overview.ts';
import { guardOwnPages } from './policy.ts';
import { removing } from './removing.ts';
import { versionsRoutes } from './versions.ts';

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
  app.register(artifacts(db), { prefix: '/api' });
  app.register(artifactPage(db), { prefix: '/api' });
  app.register(overview(db), { prefix: '/api' });
  app.register(foldersRoutes(db), { prefix: '/api' });
  app.register(removing(db), { prefix: '/api' });
  app.register(versionsRoutes(db), { prefix: '/api' });
  return app;
}
