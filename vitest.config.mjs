import { defineConfig } from 'vitest/config';

// Testes do servidor (/server). Variáveis falsas: nenhum teste fala com o Supabase ou com o Gmail.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['server/**/*.test.js'],
    env: {
      SUPABASE_URL: 'http://supabase.teste',
      SUPABASE_SERVICE_ROLE_KEY: 'chave-de-teste',
      JWT_SECRET: 'segredo-de-teste',
      EMAIL: 'isendit@teste.local',
      EMAIL_PW: 'senha-de-teste',
      NEXT_PUBLIC_BASE_URL: 'http://localhost:3000',
    },
  },
});
