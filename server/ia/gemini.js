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

/**
 * Gemini (`generateContent`), por `fetch`. A chave vai no cabeçalho, nunca na URL. Só com faturamento ativo no projeto
 * (server/ia/provedor.js). Nomes conferidos no discovery da API v1beta: `responseFormat.text` substituiu
 * `responseSchema` e `responseMimeType`, e o `mimeType` dele é um enum (`APPLICATION_JSON`).
 */
const URL_MODELOS = 'https://generativelanguage.googleapis.com/v1beta/models';

export const MODELO_PADRAO = 'gemini-3.5-flash-lite';

const RECUSAS = new Set(['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII']);

/** `retryDelay` ("34s") do RetryInfo no corpo do 429, ou o cabeçalho `retry-after`. */
function segundosDaCota(headers, corpo) {
  const detalhes = Array.isArray(corpo?.error?.details) ? corpo.error.details : [];
  return lerSegundos(headers.get('retry-after')) ?? lerSegundos(detalhes.find((d) => d?.retryDelay)?.retryDelay);
}

export async function interpretar({ sistema, mensagem, esquema, maxTokens, modelo, chave }) {
  const { status, headers, corpo } = await comNovaTentativa(async () => {
    const r = await postJson(`${URL_MODELOS}/${encodeURIComponent(modelo)}:generateContent`, {
      headers: { 'x-goog-api-key': chave },
      corpo: {
        systemInstruction: { parts: [{ text: sistema }] },
        contents: [{ role: 'user', parts: [{ text: mensagem }] }],
        generationConfig: {
          responseFormat: { text: { mimeType: 'APPLICATION_JSON', schema: esquemaJson(esquema) } },
          thinkingConfig: { thinkingLevel: 'MINIMAL' },
          maxOutputTokens: maxTokens,
        },
      },
    });
    if (r.status >= 500) throw erroDoStatus(r.status);
    return r;
  });

  if (status !== 200) throw erroDoStatus(status, { segundos: segundosDaCota(headers, corpo) });
  const candidato = corpo?.candidates?.[0];
  if (corpo?.promptFeedback?.blockReason || RECUSAS.has(candidato?.finishReason)) throw new ErroDeIa('recusada');
  if (candidato?.finishReason !== 'STOP') throw new ErroDeIa('invalida');
  const texto = (candidato.content?.parts ?? [])
    .filter((p) => !p.thought)
    .map((p) => p.text ?? '')
    .join('');
  const uso = corpo.usageMetadata;
  return {
    dados: conferir(esquema, lerJson(texto)),
    tokensEntrada: contar(uso?.promptTokenCount),
    // O raciocínio é cobrado como saída e vem separado.
    tokensSaida: contar(uso?.candidatesTokenCount, uso?.thoughtsTokenCount),
  };
}
