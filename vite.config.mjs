import { fileURLToPath, URL } from 'node:url';
import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// Fluxo padrão: `vercel dev` serve o front (Vite) e as funções de /api.
// Opcional: com `npm run dev` puro, defina API_PROXY_TARGET (ex.: http://localhost:3000,
// um `vercel dev` rodando) para encaminhar /api para lá.
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const apiTarget = env.API_PROXY_TARGET;

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
    },
    server: apiTarget
      ? { proxy: { '/api': { target: apiTarget, changeOrigin: true } } }
      : undefined,
    build: { outDir: 'dist' },
  };
});
