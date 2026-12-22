import { defineConfig } from 'cf/config';

/** The site is all static files, so the Worker has no code of its own: `npm run deploy` uploads dist. */
export default defineConfig({ worker: { name: 'calc', compatibilityDate: '2026-12-22' } });
