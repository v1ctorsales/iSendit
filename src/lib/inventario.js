/**
 * Inventário da localidade no front (T0): que categoria vale em cada campo do formulário de regra. Espelha
 * `server/regra-inventario.js` (o servidor confere de novo; este é só para a lista de sugestões).
 */

import { descricaoDoPool, descricaoDoVip, INTERFACE_QUALQUER } from './nat';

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

/** `set member a, b` → `a, b` (mais legível na lista de sugestões). */
export const infoLegivel = (o) => (o.info ? o.info.replace(/^set member\s+/, '') : o.info);

/**
 * Sugestões do ChipsInput para um campo: `[{ nome, info, grupo, vip?, pendente? }]`. `vip` (023): selo VIP. `pendente` (T1 fase 3, de `objetos.list`):
 * `{ tarefaId, numero, status }` do chamado ainda não concluído que pediu o objeto (selo "Pendente – chamado #N").
 */
export function sugestoesDoCampo(objetos, campo) {
  const aceita = ACEITA[campo];
  return objetos.filter(aceita).map((o) => ({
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
 * payload) levam a descrição e o `nat`: a checagem da interface vale antes de a lista voltar.
 */
export function objetoDoChamado({ formType, nome, macs, vip, ippool, taskId, numero }) {
  const lista = String(macs ?? '')
    .split(/[\s,]+/)
    .filter(Boolean);
  return {
    nome,
    info:
      formType === 'mac'
        ? `set macaddr ${lista.map((m) => `"${m}"`).join(' ')}`
        : formType === 'vip'
          ? descricaoDoVip(vip)
          : formType === 'ippool'
            ? descricaoDoPool(ippool)
            : null,
    categoria: CATEGORIA_DO_TIPO[formType] ?? CATEGORIA_PADRAO,
    ...(formType === 'vip' ? { nat: { tipo: 'static-nat', extintf: vip.extintf || INTERFACE_QUALQUER } } : {}),
    ...(formType === 'ippool' ? { nat: { tipo: ippool.tipo } } : {}),
    pendente: { tarefaId: taskId, numero: numero ?? null, status: 'aberto' },
  };
}

/** O objeto cabe no campo da regra (`enderecoOrigem`, `enderecoDestino`, `servico`...)? */
export const cabeNoCampo = (objeto, campo) => Boolean(ACEITA[campo]?.(objeto));
