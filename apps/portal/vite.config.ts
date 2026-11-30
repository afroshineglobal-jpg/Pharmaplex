import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const pkg = (path: string) => fileURLToPath(new URL(`../../packages/${path}`, import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: {
    alias: {
      '@pharmaplex/contracts': pkg('contracts/src/index.ts'),
      '@pharmaplex/domain': pkg('domain/src/index.ts'),
      '@pharmaplex/api-client': pkg('api-client/src/index.ts'),
      '@pharmaplex/ui/styles.css': pkg('ui/src/styles.css'),
      '@pharmaplex/ui': pkg('ui/src/index.ts'),
    },
  },
  // The admin app uses 5173; the portal runs beside it on 5174.
  server: { port: 5174, proxy: { '/api': 'http://localhost:3000' } },
  preview: { port: 4174, proxy: { '/api': 'http://localhost:3000' } },
});
