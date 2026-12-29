/**
 * Variáveis de ambiente do servidor, validadas no carregamento do módulo.
 *
 * Falta de variável NÃO lança aqui: no Windows, um erro no carregamento derruba o `vercel dev`
 * inteiro. Em vez disso, os nomes que faltam ficam em `variaveisFaltando`, aparecem no log uma
 * vez e o `defineEndpoint` responde 500 ("Servidor sem configuração") a toda requisição.
 * As de e-mail são opcionais (`{ opcional: true }`): sem elas, só o envio de e-mail falha. As de IA também: sem elas,
 * só o Pedir com IA fica indisponível.
 * As de criptografia de campos (CRIPTO_*) são obrigatórias e validadas em server/cripto-chaves.js (docs/cripto.md).
 */
import { lerChavesCripto } from './cripto-chaves.js';

const DEFINICOES = [
  ['SUPABASE_URL', 'NEXT_PUBLIC_SUPABASE_URL'],
  // Só no servidor. Nunca com prefixo VITE_ (iria para o bundle do front).
  ['SUPABASE_SERVICE_ROLE_KEY'],
  ['JWT_SECRET'],
  // E-mail (Resend). Opcionais: sem elas o e-mail fica desligado, mas o resto da API funciona.
  ['RESEND_API_KEY', undefined, { opcional: true }],
  ['EMAIL_FROM', undefined, { opcional: true }],
  ['EMAIL_REPLY_TO', undefined, { opcional: true }],
  // Pedir com IA. Opcionais: sem elas o recurso fica indisponível (server/ia/provedor.js, que as interpreta e avisa).
  ['IA_PROVEDOR', undefined, { opcional: true }],
  ['IA_MODELO', undefined, { opcional: true }],
  ['GROQ_API_KEY', undefined, { opcional: true }],
  ['GEMINI_API_KEY', undefined, { opcional: true }],
  ['GEMINI_FATURAMENTO_ATIVO', undefined, { opcional: true }],
  ['ANTHROPIC_API_KEY', undefined, { opcional: true }],
  ['IA_LIMITE_DIA', undefined, { opcional: true }],
  ['IA_LIMITE_DIA_CLIENTE', undefined, { opcional: true }],
  ['BASE_URL', 'NEXT_PUBLIC_BASE_URL', { soFallback: true }],
];

const valores = {};
const faltando = [];
const opcionaisFaltando = [];

for (const [nome, fallback, opcoes] of DEFINICOES) {
  const valor = (opcoes?.soFallback ? undefined : process.env[nome]) || (fallback ? process.env[fallback] : undefined);
  if (valor) valores[nome] = valor;
  else if (opcoes?.opcional) opcionaisFaltando.push(nome);
  else faltando.push(opcoes?.soFallback ? fallback : fallback ? `${nome} (ou ${fallback})` : nome);
}

// Chaves de criptografia de campos: formato, 32 bytes, kid ativo presente. Só o nome e o motivo vão para a lista.
const cripto = lerChavesCripto(process.env);
faltando.push(...cripto.problemas);

/** Chaves decodificadas (Buffers). Nunca logar. Usadas só por server/cripto.js. */
export const chavesCripto = Object.freeze({
  chaves: cripto.chaves,
  ativa: cripto.ativa,
  indice: cripto.indice,
  indiceAnterior: cripto.indiceAnterior,
});

/** Nomes das variáveis que faltam (vazio = tudo certo). */
export const variaveisFaltando = Object.freeze(faltando);

if (faltando.length) {
  console.error(`[env] Variáveis de ambiente faltando: ${faltando.join(', ')}. Veja o .env.example.`);
}

const emailFaltando = opcionaisFaltando.filter((nome) => nome === 'RESEND_API_KEY' || nome === 'EMAIL_FROM');
if (emailFaltando.length) {
  console.warn(`[env] E-mail desligado: faltam ${emailFaltando.join(', ')}`);
}

export const env = Object.freeze(valores);
