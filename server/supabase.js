import { createClient } from '@supabase/supabase-js';
import { env } from './env.js';

/**
 * Cliente único do Supabase com a service role. Criado no escopo do módulo, então é
 * reaproveitado entre invocações "quentes" da mesma função.
 * A service role ignora o RLS: o isolamento entre empresas é feito no código, sempre com o
 * tenant vindo do token (nunca do body).
 */
// Sem configuração, o cliente nasce com valores inertes (o defineEndpoint já recusa a requisição).
export const supabase = createClient(
  env.SUPABASE_URL || 'http://configuracao-ausente.invalid',
  env.SUPABASE_SERVICE_ROLE_KEY || 'configuracao-ausente',
  { auth: { persistSession: false, autoRefreshToken: false } }
);

/**
 * Transforma o erro do Supabase num Error interno (vira 500 "Erro interno" no defineEndpoint).
 * A mensagem do Supabase nunca chega ao cliente; só o código vai para o log.
 */
export function falhaNoBanco(contexto, error) {
  const erro = new Error(`${contexto} (${error?.code || 'sem código'})`);
  erro.name = 'DatabaseError';
  return erro;
}
