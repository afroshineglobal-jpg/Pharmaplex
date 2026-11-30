import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const pkg = (path: string) => fileURLToPath(new URL(`../../packages/${path}`, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    // Use the shared packages' TypeScript source directly.
    alias: {
      '@pharmaplex/contracts': pkg('contracts/src/index.ts'),
      '@pharmaplex/domain': pkg('domain/src/index.ts'),
      '@pharmaplex/api-client': pkg('api-client/src/index.ts'),
      '@pharmaplex/ui/styles.css': pkg('ui/src/styles.css'),
      '@pharmaplex/ui': pkg('ui/src/index.ts'),
    },
  },
  server: { port: 5173, proxy: { '/api': 'http://localhost:3000' } },
  preview: { port: 4173, proxy: { '/api': 'http://localhost:3000' } },
});
