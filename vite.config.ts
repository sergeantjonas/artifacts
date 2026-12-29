import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { ui } from '@vyoh/ui/vite';
import { defineConfig } from 'vite';

// `pnpm dev` picks a free port for the server, so two projects can run at once.
const server = `http://127.0.0.1:${process.env.PORT || 3000}`;

export default defineConfig({
  plugins: [react(), tailwindcss(), ui()],
  build: {
    outDir: 'dist/web',
    emptyOutDir: true,
    rolldownOptions: {
      output: {
        // The libraries are nearly all of the page and change far less often. In a
        // file of their own they stay in the browser's cache when the page changes.
        // The pages of the keys load later, and use none that the first page does not have.
        // With `entriesAware` that split this file in two, which made the first visit larger.
        codeSplitting: { groups: [{ name: 'vendor', test: /node_modules/ }] },
      },
    },
  },
  server: {
    // The server has its own, stricter one in `src/server/policy.ts`. Here the port can change.
    headers: { 'content-security-policy': "frame-src 'self'; frame-ancestors 'none'" },
    // In development Vite serves the page and passes the rest on to Fastify.
    // Written out, because the short form gives the server another host than the page has.
    // It then takes a change from a phone in the same network for one from another site.
    proxy: { '/api': { target: server }, '/health': { target: server } },
  },
});
