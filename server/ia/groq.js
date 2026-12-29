import {
  comNovaTentativa,
  conferir,
  contar,
  erroDoStatus,
  ErroDeIa,
  esquemaJson,
  lerJson,
  lerSegundos,
  postJson,
} from './comum.js';

/** Groq, por `fetch` (API compatível com a da OpenAI). https://console.groq.com/docs/structured-outputs */
const URL_CHAT = 'https://api.groq.com/openai/v1/chat/completions';

export const MODELO_PADRAO = 'openai/gpt-oss-120b';

export async function interpretar({ sistema, mensagem, esquema, nomeEsquema, maxTokens, modelo, chave }) {
  const { status, headers, corpo } = await comNovaTentativa(async () => {
    const r = await postJson(URL_CHAT, {
      headers: { authorization: `Bearer ${chave}` },
      corpo: {
        model: modelo,
        messages: [
          { role: 'system', content: sistema },
          { role: 'user', content: mensagem },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: nomeEsquema, strict: true, schema: esquemaJson(esquema) },
        },
        reasoning_effort: 'low',
        include_reasoning: false,
        max_completion_tokens: maxTokens,
      },
    });
    if (r.status >= 500) throw erroDoStatus(r.status);
    return r;
  });

  if (status !== 200) {
    // O modelo gerou algo fora do esquema (400 com este código): é a resposta, não a configuração.
    if (corpo?.error?.code === 'json_validate_failed') throw new ErroDeIa('invalida', { status });
    throw erroDoStatus(status, { segundos: lerSegundos(headers.get('retry-after')) });
  }
  const escolha = corpo?.choices?.[0];
  if (escolha?.finish_reason !== 'stop') throw new ErroDeIa('invalida');
  return {
    dados: conferir(esquema, lerJson(escolha.message?.content)),
    tokensEntrada: contar(corpo.usage?.prompt_tokens),
    tokensSaida: contar(corpo.usage?.completion_tokens),
  };
}
