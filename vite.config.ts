import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Keep dependency chunking under Vite/Rollup control.
// Manually splitting Firebase packages created circular chunks that could
// prevent the browser from evaluating the app entry bundle.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '0.0.0.0',
    port: 3000,
    allowedHosts: true,
  },
});
