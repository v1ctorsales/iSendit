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
 * em que campo da regra ele pode ser escolhido ('endereco' | 'enderecoOrigem' (MAC) | 'servico' | 'enderecoDestino' (VIP)
 * | 'ippool'). `objetos` (só a VPN precisa): o inventário, para os membros de um grupo de endereços.
 */
export function resultadoDoPainel(contexto, enviado, objetos = []) {
  const { formType, nome, ip, masc, membros, macs, vip, ippool, resposta } = enviado;
  const objeto = objetoDoChamado({
    formType,
    nome,
    ip,
    masc,
    membros,
    macs,
    vip,
    ippool,
    taskId: resposta?.taskId,
    numero: resposta?.numero,
  });
  const cabe = cabeNoCampo(objeto, contexto.campo, objetos);
  return { objeto, cabe, outroCampo: cabe ? null : campoDoObjeto(formType, categoriaDe(objeto)) };
}

/**
 * Por que o objeto pedido pelo painel não cabe no campo da VPN (T2): `soServicos` (campo Serviços) ou, nas redes, o tipo do
 * objeto; `ip` só não cabe quando é `0.0.0.0/0`.
 */
export function motivoNaoCabeNaVpn(contexto, formType) {
  if (contexto.campo === 'servico') return 'soServicos';
  if (['servico', 'grupoServico'].includes(formType)) return 'servico';
  return { ip: 'internet', addressGroup: 'grupo' }[formType] ?? formType;
}

/** Campo da regra em que um objeto pode ser escolhido (texto do aviso "não cabe"). */
function campoDoObjeto(formType, categoria) {
  if (['servico', 'grupo_servico'].includes(categoria)) return 'servico';
  if (formType === 'mac') return 'enderecoOrigem';
  if (categoria === 'vip') return 'enderecoDestino';
  if (categoria === 'ippool') return 'ippool';
  return 'endereco';
}

/**
 * Seleciona o objeto novo no campo da regra (estado do reducer): entra nos chips (sem repetir) e sai do texto ainda não
 * confirmado o item com o mesmo nome (sem diferenciar maiúsculas); o resto do texto fica. IP pool (023): um só, no lugar
 * do anterior.
 */
export function selecionarNoCampo(state, chave, nome) {
  if (chave === 'natPool') return { ...state, natOpcao: 'pool', natPool: nome };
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
