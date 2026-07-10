import { defineConfig } from 'vite';

export default defineConfig({
  root: '.',
  publicDir: 'public',
  build: {
    outDir: 'dist',
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        manualChunks: {
          // Split heavy viz libs into parallel-loaded vendor chunks.
          maplibre: ['maplibre-gl'],
          echarts: ['echarts'],
        },
      },
    },
  },
  server: {
    open: true,
  },
  esbuild: {
    supported: { 'class-field': true, 'class-static-field': true },
  },
  optimizeDeps: {
    esbuildOptions: {
      supported: { 'class-field': true, 'class-static-field': true },
    },
  },
});
