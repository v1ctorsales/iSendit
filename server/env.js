/**
 * Variáveis de ambiente do servidor, validadas no carregamento do módulo.
 *
 * Falta de variável NÃO lança aqui: no Windows, um erro no carregamento derruba o `vercel dev`
 * inteiro. Em vez disso, os nomes que faltam ficam em `variaveisFaltando`, aparecem no log uma
 * vez e o `defineEndpoint` responde 500 ("Servidor sem configuração") a toda requisição.
 */

const DEFINICOES = [
  ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'],
  // Só no servidor. Nunca com prefixo VITE_ (iria para o bundle do front).
  ['SUPABASE_SERVICE_ROLE_KEY'],
  ['JWT_SECRET'],
  ['EMAIL'],
  ['EMAIL_PW'],
  ['BASE_URL', 'NEXT_PUBLIC_BASE_URL', { soFallback: true }],
];

const valores = {};
const faltando = [];

for (const [nome, fallback, opcoes] of DEFINICOES) {
  const valor = (opcoes?.soFallback ? undefined : process.env[nome]) || (fallback ? process.env[fallback] : undefined);
  if (valor) valores[nome] = valor;
  else faltando.push(opcoes?.soFallback ? fallback : fallback ? `${nome} (ou ${fallback})` : nome);
}

/** Nomes das variáveis que faltam (vazio = tudo certo). */
export const variaveisFaltando = Object.freeze(faltando);

if (faltando.length) {
  console.error(`[env] Variáveis de ambiente faltando: ${faltando.join(', ')}. Veja o .env.example.`);
}

export const env = Object.freeze(valores);
