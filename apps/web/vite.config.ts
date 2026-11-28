import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // onnxruntime-web loads its own WebAssembly; pre-bundling it breaks that.
  optimizeDeps: { exclude: ['onnxruntime-web'] },
  server: {
    port: 5173,
    // The browser only ever talks to /api; Vite forwards it to the witness server.
    proxy: { '/api': 'http://127.0.0.1:8787' },
  },
});
