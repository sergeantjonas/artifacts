import type { Server } from '@vyoh/server';
import { SANDBOX } from '../contract/sandbox.ts';

// The hosts that claude.ai allows its own artifacts, so what loads there loads here.
const STYLES = [
  'https://cdnjs.cloudflare.com',
  'https://cdn.jsdelivr.net/npm/',
  'https://unpkg.com',
];
const SCRIPTS = [
  ...STYLES,
  'https://cdn.jsdelivr.net/pyodide/',
  'https://cdn.jsdelivr.net/gh/python-visualization/',
  'https://cdn.tailwindcss.com',
  'https://code.jquery.com',
  'https://cdn.plot.ly',
];

// The sandbox alone is not enough: a browser sends the password of nginx along with a
// form or a `fetch` from it. So an artifact also reaches nothing but these hosts.
const RULES = {
  sandbox: [SANDBOX],
  'default-src': ["'none'"],
  'script-src': ["'unsafe-inline'", "'unsafe-eval'", 'blob:', 'data:', ...SCRIPTS],
  'style-src': ["'unsafe-inline'", 'https://fonts.googleapis.com', ...STYLES],
  'font-src': ['data:', 'https://fonts.gstatic.com', ...STYLES],
  'img-src': ['data:', 'blob:'],
  'media-src': ['data:', 'blob:'],
  'connect-src': ['data:', 'blob:'],
  'worker-src': ['blob:', 'data:'],
  'form-action': ["'none'"],
  'base-uri': ["'none'"],
  'frame-ancestors': ["'self'"],
};

/** The header of an artifact. */
export const ARTIFACT_POLICY = Object.entries(RULES)
  .map(([name, values]) => `${name} ${values.join(' ')}`)
  .join('; ');

/**
 * Every other answer says which addresses a frame in it may go to. No rule of an artifact
 * keeps it from going to another address in its own place, with what was typed in it or to
 * a `GET` of the app. This one does, because it counts for the frame around it.
 */
export function guardOwnPages(app: Server): void {
  app.addHook('onSend', async ({ protocol, host }, reply) => {
    if (reply.hasHeader('content-security-policy')) return;
    const artifacts = `${protocol}://${host}/api/artifacts/`;
    reply.header('content-security-policy', `frame-src ${artifacts}; frame-ancestors 'none'`);
  });
}
