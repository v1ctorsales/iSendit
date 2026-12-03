import { fileURLToPath, URL } from 'node:url';
import { defineConfig } from 'vitest/config';

// Testes do servidor (/server) e das partes puras do front (src: i18n, planos).
// Variáveis falsas: nenhum teste fala com o Supabase ou com o Resend.
export default defineConfig({
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    environment: 'node',
    include: ['server/**/*.test.js', 'src/**/*.test.js'],
    env: {
      SUPABASE_URL: 'http://supabase.teste',
      SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste',
      JWT_SECRET: 'segredo-de-teste',
      RESEND_API_KEY: 're_teste',
      EMAIL_FROM: 'iSendIt <nao-responda@teste.local>',
      NEXT_PUBLIC_BASE_URL: 'http://localhost:3000',
    },
  },
});
