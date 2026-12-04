/**
 * Links antigos das Configurações da Administradora. A aba Localidades (e antes dela as abas Interfaces e Importar)
 * saiu: as localidades são configuradas pela aba Clientes. Os links salvos continuam valendo:
 *
 *   ?aba=localidades                         → ?aba=clientes
 *   ?aba=localidades&filha=<uuid>            → ?aba=clientes&cliente=<uuid>&secao=localidades (se o cliente existir)
 *   ?aba=localidades&localidade=X[&secao=S]  → com cliente: ?aba=clientes&cliente=<uuid>&secao=localidades&localidade=X[&lsecao=S]
 *                                              sem cliente: ?aba=clientes&localidade=X[&lsecao=S]
 *                                              inexistente: ?aba=clientes
 *   ?aba=interfaces|importar&localidade=X    → o mesmo, com lsecao=interfaces|importar
 */

export const ABAS_ANTIGAS = Object.freeze(['localidades', 'interfaces', 'importar']);

/** Seções do painel da localidade que vão para `lsecao` (geral é o padrão e não entra na URL). */
const SECOES_LOCALIDADE = ['interfaces', 'importar'];

/** true se a aba pedida é uma das antigas (só para a Administradora). */
export const ehLinkAntigo = (aba) => ABAS_ANTIGAS.includes(aba);

/**
 * Traduz os parâmetros de um link antigo para os da aba Clientes. `pedido` = { aba, localidade, secao, filha } (strings
 * ou null); `localidades` = [{ nome, filha: { uuid } | null }] (localidades.list da Administradora); `clientes` = uuids
 * dos clientes dela. Devolve o objeto de parâmetros novo (na ordem da URL) ou null se não for link antigo.
 */
export function traduzirLinkAntigo(pedido, { localidades = [], clientes = [] } = {}) {
  const { aba, localidade, secao, filha } = pedido ?? {};
  if (!ehLinkAntigo(aba)) return null;

  const lsecao = aba === 'localidades' ? (SECOES_LOCALIDADE.includes(secao) ? secao : null) : aba;

  if (localidade) {
    const encontrada = localidades.find((l) => l.nome === localidade);
    if (!encontrada) return { aba: 'clientes' };
    const dono = encontrada.filha?.uuid ?? null;
    return {
      aba: 'clientes',
      ...(dono ? { cliente: dono, secao: 'localidades' } : {}),
      localidade,
      ...(lsecao ? { lsecao } : {}),
    };
  }

  if (aba === 'localidades' && filha && clientes.includes(filha)) {
    return { aba: 'clientes', cliente: filha, secao: 'localidades' };
  }
  return { aba: 'clientes' };
}
