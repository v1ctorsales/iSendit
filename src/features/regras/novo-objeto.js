/**
 * Regras puras do painel Novo objeto da regra (T1 fase 3), testadas em novo-objeto.test.js.
 */
import { splitTokens } from '@/components/forms/chips';
import { cabeNoCampo, categoriaDe, objetoDoChamado } from '@/lib/inventario';

/** Nome sugerido para o objeto novo: o último item do texto da pesquisa do campo, aparado ("" sem texto). */
export const nomeDaPesquisa = (texto) => splitTokens(texto).at(-1) ?? '';

/**
 * Contexto de abertura do painel a partir do campo da regra (`{ chave, id, campo, pedir }` de CAMPOS) e do texto da
 * pesquisa: tipo sugerido (endereço → IP/sub-rede; serviço → Serviço) e o nome.
 */
export const contextoDoCampo = (cfg, texto) => ({
  chave: cfg.chave,
  id: cfg.id,
  campo: cfg.campo,
  tipo: cfg.pedir,
  nome: nomeDaPesquisa(texto),
});

/**
 * Resultado do envio pelo painel: o objeto (como entra no inventário), se ele cabe no campo que abriu o painel e, se não,
 * em que campo da regra ele pode ser escolhido ('endereco' | 'enderecoOrigem' (MAC) | 'servico').
 */
export function resultadoDoPainel(contexto, { formType, nome, macs, resposta }) {
  const objeto = objetoDoChamado({ formType, nome, macs, taskId: resposta?.taskId, numero: resposta?.numero });
  const cabe = cabeNoCampo(objeto, contexto.campo);
  const categoria = categoriaDe(objeto);
  const outroCampo = cabe
    ? null
    : ['servico', 'grupo_servico'].includes(categoria)
      ? 'servico'
      : formType === 'mac'
        ? 'enderecoOrigem'
        : 'endereco';
  return { objeto, cabe, outroCampo };
}

/**
 * Seleciona o objeto novo no campo da regra (estado do reducer): entra nos chips (sem repetir) e sai do texto ainda não
 * confirmado o item com o mesmo nome (sem diferenciar maiúsculas); o resto do texto fica.
 */
export function selecionarNoCampo(state, chave, nome) {
  const chips = state[chave];
  const texto = splitTokens(state[`${chave}Text`])
    .filter((token) => token.toLowerCase() !== nome.toLowerCase())
    .join(', ');
  return {
    ...state,
    [chave]: chips.includes(nome) ? chips : [...chips, nome],
    [`${chave}Text`]: texto,
  };
}
