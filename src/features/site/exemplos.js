/*
 * Exemplos fictícios, no formato exato que o iSendIt gera hoje (docs/api.md → createRegra / createObjeto).
 * Só ilustração: nada aqui chama a API. O formato do script é o mesmo nos dois idiomas; os dados fictícios
 * (nomes, localidade, comentário) vêm do dicionário (`site.exemplo`), para a versão em inglês não mostrar
 * texto em português.
 */
const q = (lista) => lista.map((v) => `"${v}"`).join(' ');

export const scriptDaRegra = (r) => `config firewall policy
    edit 0
    set name "${r.nome}"
    set srcintf "${r.origem.interface}"
    set dstintf "${r.destino.interface}"
    set action "${r.acao}"
    set srcaddr ${q(r.origem.objetos)}
    set dstaddr ${q(r.destino.objetos)}
    set schedule "always"
    set service ${q(r.portas)}
    set nat "${r.nat}"
    set comment "${r.descricao}"
next
end`;

export const scriptDoObjeto = (o) => `config firewall address
    edit "${o.nome}"
    set subnet "${o.ip}${o.prefixo}"
    set comment "${o.descricao}"
next
end`;

/** Exemplo de regra e de objeto no idioma ativo (`t` do useI18n), com os scripts. */
export function exemplosDo(t) {
  const { regra: r, objeto: o } = t('site.exemplo');
  const regra = {
    localidade: r.localidade,
    nome: r.nome,
    origem: { interface: 'LAN', objetos: [r.objetoOrigem] },
    destino: { interface: 'WAN', objetos: [r.objetoDestino] },
    portas: ['HTTPS'],
    acao: 'accept',
    nat: 'enable',
    descricao: r.descricao,
  };
  const objeto = { nome: o.nome, ip: '10.20.0.15', prefixo: '/32', descricao: o.descricao };
  return { regra, objeto, scriptRegra: scriptDaRegra(regra), scriptObjeto: scriptDoObjeto(objeto) };
}
