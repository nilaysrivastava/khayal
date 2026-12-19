import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [react()],
  // amazon-cognito-identity-js pulls in `buffer`, which expects Node's `global` (dev server crashed without this).
  define: { global: 'globalThis' },
  build: {
    outDir: 'dist',
    rollupOptions: {
      output: {
        // Keep the landing page light: auth SDK and animation in their own cacheable chunks.
        manualChunks: { cognito: ['amazon-cognito-identity-js'], motion: ['motion'], react: ['react', 'react-dom'] },
      },
    },
  },
});
