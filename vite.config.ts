import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Keep Firebase in Vite's default graph: manually splitting Firebase previously
// introduced circular chunks. Isolate React itself to reduce the initial app chunk.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Firebase Auth validates SDK object identity at runtime. Force every
  // firebase subpath to resolve through one package instance in the bundle.
  resolve: {
    dedupe: ['firebase'],
  },
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('/node_modules/react/') ||
              id.includes('/node_modules/react-dom/') ||
              id.includes('/node_modules/scheduler/')) {
            return 'vendor-react';
          }
        },
      },
    },
  },
});
