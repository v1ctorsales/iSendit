/**
 * Inventário da localidade no front (T0): que categoria vale em cada campo do formulário de regra. Espelha
 * `server/regra-inventario.js` (o servidor confere de novo; este é só para a lista de sugestões).
 */

import { descricaoDoPool, descricaoDoVip, INTERFACE_QUALQUER } from './nat';
import { prefixToMask } from './net';
import { filtroDeRedes } from './redes';

export const CATEGORIA_PADRAO = 'endereco';

/** Linhas anteriores à 016 não têm categoria: são endereços. */
export const categoriaDe = (o) => o.categoria ?? CATEGORIA_PADRAO;

export const temMac = (o) => Boolean(o.info && o.info.toLowerCase().includes('set macaddr'));

/** VIP ou grupo de VIP (023). */
export const ehVip = (o) => ['vip', 'grupo_vip'].includes(categoriaDe(o));

/** VIP que pode ir no destino de uma regra: os de tipo `access-proxy` estão no inventário só pelo nome. */
const ehVipDeDestino = (o) => ehVip(o) && o.nat?.tipo !== 'access-proxy';

const GRUPOS = new Set(['grupo_endereco', 'grupo_servico', 'grupo_usuario', 'grupo_vip']);

/** Campo do formulário → aceita o objeto? */
export const ACEITA = {
  enderecoOrigem: (o) => ['endereco', 'grupo_endereco'].includes(categoriaDe(o)),
  // Destino sem MAC (contrato: objetos com `set macaddr` não aparecem como destino).
  // VIP e grupo de VIP (023) só no destino.
  enderecoDestino: (o) => (['endereco', 'grupo_endereco'].includes(categoriaDe(o)) && !temMac(o)) || ehVipDeDestino(o),
  servico: (o) => ['servico', 'grupo_servico'].includes(categoriaDe(o)),
  usuario: (o) => categoriaDe(o) === 'usuario',
  grupoUsuario: (o) => categoriaDe(o) === 'grupo_usuario',
  // 023: IP pool do NAT da regra.
  ippool: (o) => categoriaDe(o) === 'ippool',
};

/** `(objeto) => boolean` do campo. `redeVpn` (T2) precisa do inventário: um grupo só vale se todos os membros são sub-redes. */
const filtroDoCampo = (campo, objetos) => (campo === 'redeVpn' ? filtroDeRedes(objetos) : ACEITA[campo]);

/** `set member a, b` → `a, b` (mais legível na lista de sugestões). */
export const infoLegivel = (o) => (o.info ? o.info.replace(/^set member\s+/, '') : o.info);

/**
 * Sugestões do ChipsInput para um campo: `[{ nome, info, grupo, vip?, pendente? }]`. `vip` (023): selo VIP. `pendente` (T1 fase 3, de `objetos.list`):
 * `{ tarefaId, numero, status }` do chamado ainda não concluído que pediu o objeto (selo "Pendente – chamado #N").
 */
export function sugestoesDoCampo(objetos, campo) {
  const aceita = filtroDoCampo(campo, objetos);
  return objetos
    .filter((o) => aceita(o))
    .map((o) => ({
      nome: o.nome,
      info: infoLegivel(o),
      grupo: GRUPOS.has(categoriaDe(o)),
      ...(ehVip(o) ? { vip: true } : {}),
      ...(o.pendente ? { pendente: o.pendente } : {}),
    }));
}

/** Categoria do inventário de cada tipo de objeto pedido (`formType`), como o servidor grava (T0 fase 3). */
export const CATEGORIA_DO_TIPO = {
  ip: 'endereco',
  fqdn: 'endereco',
  mac: 'endereco',
  addressGroup: 'grupo_endereco',
  servico: 'servico',
  grupoServico: 'grupo_servico',
  vip: 'vip',
  ippool: 'ippool',
};

/**
 * O objeto que um chamado recém-criado pôs no inventário (T1 fase 3), no formato de `objetos.list`, para entrar na lista
 * em cache antes de ela voltar do servidor (e para saber em que campo da regra ele cabe, com `ACEITA`). O MAC leva o
 * `set macaddr` no `info` (fica fora do destino, como o importado). VIP e IP pool (023; `vip`/`ippool` = os campos do
 * payload) levam a descrição e o `nat`: a checagem da interface vale antes de a lista voltar. IP/sub-rede (`ip`, `masc`) e
 * grupo de endereços (`membros`) levam o `info` do servidor (T2): a VPN calcula as redes com ele.
 */
export function objetoDoChamado({ formType, nome, ip, masc, membros, macs, vip, ippool, taskId, numero }) {
  return {
    nome,
    info: infoDoChamado({ formType, ip, masc, membros, macs, vip, ippool }),
    categoria: CATEGORIA_DO_TIPO[formType] ?? CATEGORIA_PADRAO,
    ...(formType === 'vip' ? { nat: { tipo: 'static-nat', extintf: vip.extintf || INTERFACE_QUALQUER } } : {}),
    ...(formType === 'ippool' ? { nat: { tipo: ippool.tipo } } : {}),
    pendente: { tarefaId: taskId, numero: numero ?? null, status: 'aberto' },
  };
}

/** O `info` de um objeto recém-pedido, como o servidor grava (null nos tipos em que o front não usa). */
function infoDoChamado({ formType, ip, masc, membros, macs, vip, ippool }) {
  const itens = (texto, separador) =>
    String(texto ?? '')
      .split(separador)
      .map((x) => x.trim())
      .filter(Boolean);
  switch (formType) {
    case 'ip':
      return ip ? `set subnet ${ip} ${prefixToMask(String(masc ?? '').replace('/', ''))}` : null;
    case 'addressGroup':
      return membros ? `set member ${itens(membros, ',').join(', ')}` : null;
    case 'mac':
      return `set macaddr ${itens(macs, /[\s,]+/)
        .map((m) => `"${m}"`)
        .join(' ')}`;
    case 'vip':
      return descricaoDoVip(vip);
    case 'ippool':
      return descricaoDoPool(ippool);
    default:
      return null;
  }
}

/**
 * O objeto cabe no campo (`enderecoOrigem`, `enderecoDestino`, `servico`, `redeVpn`...)? `objetos`: o inventário, para os
 * membros de um grupo (`redeVpn`).
 */
export const cabeNoCampo = (objeto, campo, objetos = []) =>
  Boolean(filtroDoCampo(campo, [...objetos, objeto])?.(objeto));
