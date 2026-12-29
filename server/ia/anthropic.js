import {
  comNovaTentativa,
  conferir,
  contar,
  erroDoStatus,
  ErroDeIa,
  lerJson,
  lerSegundos,
  TEMPO_LIMITE_MS,
} from './comum.js';

export const MODELO_PADRAO = 'claude-haiku-5-5';

/** Erro do SDK → ErroDeIa. A mensagem do SDK pode trazer a resposta do modelo: nunca sai daqui. */
function traduzirErro(err, Anthropic) {
  if (err instanceof Anthropic.RateLimitError) {
    return erroDoStatus(429, { segundos: lerSegundos(err.headers?.get('retry-after')) });
  }
  // Inclui o tempo esgotado (APIConnectionTimeoutError).
  if (err instanceof Anthropic.APIConnectionError) return new ErroDeIa('indisponivel', { repetir: true });
  if (err instanceof Anthropic.APIError && err.status) return erroDoStatus(err.status);
  return new ErroDeIa('invalida');
}

/** Anthropic, pelo SDK oficial, carregado só quando este provedor está em uso. */
export async function interpretar({ sistema, mensagem, esquema, maxTokens, modelo, chave }) {
  const [{ default: Anthropic }, { zodOutputFormat }] = await Promise.all([
    import('@anthropic-ai/sdk'),
    import('@anthropic-ai/sdk/helpers/zod'),
  ]);
  // maxRetries 0: o SDK também repetiria o 429. A segunda tentativa é a do comNovaTentativa, como nos outros.
  const cliente = new Anthropic({ apiKey: chave, timeout: TEMPO_LIMITE_MS, maxRetries: 0, logLevel: 'off' });

  // `parse` próprio, que não lança: com JSON cortado, o do SDK lançaria antes de o `stop_reason` poder ser lido.
  const format = { ...zodOutputFormat(esquema), parse: lerJson };
  const r = await comNovaTentativa(async () => {
    try {
      return await cliente.messages.parse({
        model: modelo,
        max_tokens: maxTokens,
        system: sistema,
        messages: [{ role: 'user', content: mensagem }],
        output_config: { format, effort: 'low' },
      });
    } catch (err) {
      throw traduzirErro(err, Anthropic);
    }
  });

  if (r.stop_reason === 'refusal') throw new ErroDeIa('recusada');
  if (r.stop_reason !== 'end_turn') throw new ErroDeIa('invalida');
  return {
    dados: conferir(esquema, r.parsed_output),
    tokensEntrada: contar(
      r.usage?.input_tokens,
      r.usage?.cache_creation_input_tokens,
      r.usage?.cache_read_input_tokens
    ),
    tokensSaida: contar(r.usage?.output_tokens),
  };
}
