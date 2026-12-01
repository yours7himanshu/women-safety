import process from 'node:process';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), 'API_PROXY_');
  const proxy = { '/api': env.API_PROXY_TARGET || 'http://localhost:3001' };
  return {
    build: { manifest: true },
    plugins: [react(), tailwindcss()],
    server: { proxy },
    preview: { proxy },
  };
});
