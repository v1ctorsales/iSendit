/**
 * T0 fase 2: a regra só com o que existe no firewall.
 *
 * - `carregarInventario`: interfaces e objetos da localidade (uma consulta cada, objetos decifrados).
 * - `conferirRegra`: cada nome enviado tem que existir no inventário do campo (tabela abaixo); 409
 *   `inventario_desatualizado` numa localidade sem serviços (importada antes da 016) e 400 `objeto_inexistente`.
 * - `VERIFICADORES_DE_NOME`: o nome está livre? (`tasks.verificarNome`, `createRegra` e `createObjeto`). Por espaço:
 *   `regra`, `endereco` (address, addrgrp e, desde a 023, vip e vipgrp), `servico` (service custom e service group)
 *   (fase 3) e `ippool` (023).
 * - `conferirMembros` (fase 3): os membros de um grupo de endereços ou de serviços existem no inventário.
 * - T1: perfis de segurança da regra (`CAMPOS_DE_PERFIL`, `lerModosDaLocalidade`, `exigirPerfisDisponiveis`,
 *   `conferirPerfisProxy`); os nomes dos perfis entram no mesmo `objeto_inexistente`, com o campo `perfis.<chave>`.
 *
 * - NAT (023): VIP e grupo de VIP só no destino, IP pool em `natPool`, a interface do VIP (`conferirInterfaceDosVips`) e o
 *   Central NAT (`exigirNatDaRegra`, `exigirNatParaObjeto`). O formato do `info` é de server/fortios/nat.js.
 *
 * Comparação de existência EXATA (o FortiOS diferencia maiúsculas em nomes de objeto). Nomes NOVOS (regra e objeto),
 * sem diferenciar maiúsculas (o FortiOS recusa a duplicata assim). Nunca loga nomes.
 */
import { decifrarLinha, decifrarLinhas } from './campos-cifrados.js';
import { CATEGORIA_PADRAO, espacoDe } from './fortios/inventario.js';
import { ehVipDeDestino, interfaceDoVipServe, interfacesParaVip, lerJsonDeNat } from './fortios/nat.js';
import { cleanAlias, separarLista } from './fortios/script.js';
import { HttpError } from './http.js';
import { falhaNoBanco, supabase } from './supabase.js';

/** Interface que o FortiGate sempre aceita (`virtual-wan-link` só se veio da importação ou foi cadastrada). */
export const INTERFACE_SEMPRE = 'any';

/** Status de chamado que ainda "pede" a regra (o nome não pode ser repetido). */
const STATUS_EM_ABERTO = ['aberto', 'em_andamento', 'aguardando_cliente'];

const categoriaDe = (o) => o.categoria ?? CATEGORIA_PADRAO;
const temMac = (o) => (o.info || '').toLowerCase().includes('set macaddr');
const ehEndereco = (o) => ['endereco', 'grupo_endereco'].includes(categoriaDe(o));
const ehVip = (o) => ['vip', 'grupo_vip'].includes(categoriaDe(o));
const ehPool = (o) => categoriaDe(o) === 'ippool';
const ehServico = (o) => ['servico', 'grupo_servico'].includes(categoriaDe(o));

/** Campo do payload → o que ele aceita (o mesmo mapa do formulário). */
const CAMPOS_DE_OBJETO = [
  { campo: 'objetoorigem', aceita: ehEndereco },
  // Destino sem MAC (contrato: objetos com `set macaddr` não aparecem como destino).
  // 023: também VIP e grupo de VIP, SÓ aqui (VIP não vale na origem nem como membro de grupo de endereços).
  {
    campo: 'objetodestino',
    aceita: (o) => (ehEndereco(o) && !temMac(o)) || (ehVip(o) && ehVipDeDestino(categoriaDe(o), o.info)),
  },
  { campo: 'porta', aceita: ehServico },
  { campo: 'objetouser', aceita: (o) => categoriaDe(o) === 'usuario' },
  { campo: 'objetogrupo', aceita: (o) => categoriaDe(o) === 'grupo_usuario' },
];

const CAMPOS_DE_INTERFACE = ['interfaceOrigem', 'interfaceDestino'];

/** T1: chave de `perfis` → categoria do inventário (cada uma é o seu espaço de nomes). */
export const CAMPOS_DE_PERFIL = Object.freeze({
  ssl: 'perfil_ssl',
  av: 'perfil_av',
  web: 'perfil_web',
  dns: 'perfil_dns',
  app: 'perfil_app',
  ips: 'perfil_ips',
  grupo: 'grupo_perfis',
});

/** Perfis que podem ser `proxy` (`set feature-set proxy`): só valem com a inspeção proxy. */
const PERFIS_COM_FEATURE_SET = ['av', 'web'];

/** `%`, `_` e `\` literais no ilike. */
const escaparLike = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);

const normalizarNome = (s) =>
  String(s ?? '')
    .trim()
    .toLowerCase();

/** Objetos da localidade decifrados (`{ nome, info, categoria, origem, tarefa_id }`), numa consulta. */
export async function carregarObjetos(empresa, localidade) {
  const { data, error } = await supabase
    .from('objetos')
    .select('id, nome, info, categoria, origem, tarefa_id')
    .eq('empresa', empresa)
    .eq('localidade', localidade);
  if (error) throw falhaNoBanco('Erro ao ler os objetos da localidade', error);
  return decifrarLinhas('objetos', data ?? []);
}

/**
 * Interfaces (`{ nome, tipo, membros }`, nomes sem o alias; `membros` decifrados, [] nas comuns) e objetos decifrados
 * (`{ nome, info, categoria }`).
 */
export async function carregarInventario(empresa, localidade) {
  const [ifs, objetos] = await Promise.all([
    supabase.from('interfaces').select('id, nome, tipo, membros').eq('empresa', empresa).eq('localidade', localidade),
    carregarObjetos(empresa, localidade),
  ]);
  if (ifs.error) throw falhaNoBanco('Erro ao ler as interfaces da localidade', ifs.error);
  const interfaces = decifrarLinhas('interfaces', ifs.data ?? []).map((i) => ({
    nome: cleanAlias(i.nome),
    tipo: i.tipo ?? 'interface',
    membros: lerLista(i.membros).map(cleanAlias),
  }));
  return { interfaces, objetos };
}

/** Localidade sem nenhum serviço = importada antes da 016: nada de regra nova até reimportar. */
export function exigirInventarioAtual(inventario) {
  if (!inventario.objetos.some(ehServico)) {
    throw new HttpError(409, 'tarefas.inventarioDesatualizado', 'inventario_desatualizado');
  }
}

/**
 * Nomes enviados que não existem no inventário do campo: `[{ campo, nomes }]` (vazio = tudo certo). Só devolve
 * o que o próprio usuário mandou.
 */
export function nomesForaDoInventario(input, inventario) {
  const faltando = [];

  const interfaces = new Set([INTERFACE_SEMPRE, ...inventario.interfaces.map((i) => i.nome)]);
  for (const campo of CAMPOS_DE_INTERFACE) {
    const nome = cleanAlias(input[campo] ?? '');
    if (nome && !interfaces.has(nome)) faltando.push({ campo, nomes: [nome] });
  }

  for (const { campo, aceita } of CAMPOS_DE_OBJETO) {
    const validos = new Set(inventario.objetos.filter(aceita).map((o) => o.nome));
    const nomes = separarLista(input[campo]).filter((nome) => !validos.has(nome));
    if (nomes.length) faltando.push({ campo, nomes: [...new Set(nomes)] });
  }

  // 023: o IP pool é um nome só (não é uma lista: vírgula no nome é do nome).
  if (input.natPool && !inventario.objetos.some((o) => ehPool(o) && o.nome === input.natPool)) {
    faltando.push({ campo: 'natPool', nomes: [input.natPool] });
  }

  // T1: cada perfil escolhido tem que existir na categoria dele (comparação exata, como os objetos).
  for (const [chave, categoria] of Object.entries(CAMPOS_DE_PERFIL)) {
    const nome = input.perfis?.[chave];
    if (!nome) continue;
    if (!inventario.objetos.some((o) => categoriaDe(o) === categoria && o.nome === nome)) {
      faltando.push({ campo: `perfis.${chave}`, nomes: [nome] });
    }
  }
  return faltando;
}

/**
 * Modos da localidade numa leitura só: `ngfwModo` (T1; null = ainda não importada com o TXT da T1) e `centralNat` (023:
 * true | false | null; null = importada com os comandos antigos).
 */
export async function lerModosDaLocalidade(empresa, localidade) {
  const { data, error } = await supabase
    .from('localidades')
    .select('ngfw_modo, central_nat')
    .eq('empresa', empresa)
    .eq('nome', localidade)
    .maybeSingle();
  if (error) throw falhaNoBanco('Erro ao ler os modos da localidade', error);
  return { ngfwModo: data?.ngfw_modo ?? null, centralNat: data?.central_nat ?? null };
}

/** 400 `nat_indisponivel` com `motivo`: `central_nat` (ligado) ou `reimportar` (não se sabe: comandos antigos). */
function natIndisponivel(centralNat) {
  const [chave, motivo] =
    centralNat === true ? ['tarefas.natCentral', 'central_nat'] : ['tarefas.natReimportar', 'reimportar'];
  return new HttpError(400, chave, 'nat_indisponivel', undefined, { motivo });
}

/** VIPs e grupos de VIP do inventário usados no destino da regra. */
function vipsDoDestino(input, inventario) {
  const nomes = new Set(separarLista(input.objetodestino));
  return inventario.objetos.filter((o) => ehVip(o) && nomes.has(o.nome));
}

/**
 * NAT da regra x Central NAT da localidade (023). Desligado (false): tudo vale. Ligado: nem NAT, nem IP pool, nem VIP no
 * destino (a política usa o IP interno, não o VIP). Null (ainda não reimportada): NAT comum funciona como sempre; IP pool
 * e VIP, só depois de reimportar.
 */
export function exigirNatDaRegra(input, inventario, centralNat) {
  if (centralNat === false) return;
  const usaNovos = Boolean(input.natPool) || vipsDoDestino(input, inventario).length > 0;
  if (usaNovos || (centralNat === true && input.nat === 'enable')) throw natIndisponivel(centralNat);
}

/** Pedir VIP ou IP pool só com o Central NAT desligado: sem reimportar não dá para saber se o nome já existe. */
export function exigirNatParaObjeto(centralNat) {
  if (centralNat !== false) throw natIndisponivel(centralNat);
}

/**
 * Cada VIP (ou grupo de VIP) do destino funciona com a interface de origem? Senão 400 `vip_interface` com
 * `campos: [{ campo: 'objetodestino', nomes }]` e a interface do VIP na mensagem. Bloqueia o envio.
 */
export function conferirInterfaceDosVips(input, inventario) {
  const origem = cleanAlias(input.interfaceOrigem);
  const errados = vipsDoDestino(input, inventario)
    .map((o) => ({ nome: o.nome, extintf: lerJsonDeNat(o.info)?.extintf }))
    .filter((v) => !interfaceDoVipServe(v.extintf, origem, inventario.interfaces));
  if (!errados.length) return;
  const itens = [...new Set(errados.map((v) => v.extintf))].join(', ');
  throw new HttpError(
    400,
    'tarefas.vipInterface',
    'vip_interface',
    { interface: itens },
    { campos: [{ campo: 'objetodestino', nomes: errados.map((v) => v.nome) }] }
  );
}

/** `extintf` de um VIP pedido: `any`, interface comum ou membro de zona / SD-WAN. Senão 400 `objeto_inexistente`. */
export function conferirInterfaceDoVipPedido(extintf, inventario) {
  if (extintf === INTERFACE_SEMPRE || interfacesParaVip(inventario.interfaces).has(extintf)) return;
  throw new HttpError(
    400,
    'tarefas.objetoInexistente',
    'objeto_inexistente',
    { itens: extintf },
    { campos: [{ campo: 'vip.extintf', nomes: [extintf] }] }
  );
}

/**
 * Perfis só numa localidade `profile-based` (T1). 400 `perfis_indisponiveis` com `motivo`: `policy_based` (fora do
 * escopo da T1) ou `reimportar` (null: importada antes da T1).
 */
export function exigirPerfisDisponiveis(ngfwModo) {
  if (ngfwModo === 'profile-based') return;
  if (ngfwModo === 'policy-based') {
    throw new HttpError(400, 'tarefas.perfisPolicyBased', 'perfis_indisponiveis', undefined, {
      motivo: 'policy_based',
    });
  }
  throw new HttpError(400, 'tarefas.perfisReimportar', 'perfis_indisponiveis', undefined, { motivo: 'reimportar' });
}

/**
 * AV e Web Filter `proxy` (`info = 'proxy'` no inventário) só com `inspecao: 'proxy'` (T1). Senão 400 `perfil_proxy`
 * com `campos: [{ campo: 'perfis.av' | 'perfis.web', nomes }]`. Roda depois de `conferirRegra` (os nomes já existem).
 */
export function conferirPerfisProxy(perfis, inventario) {
  if (perfis?.tipo !== 'individual' || perfis.inspecao === 'proxy') return;
  const campos = PERFIS_COM_FEATURE_SET.filter((chave) => perfis[chave])
    .filter((chave) =>
      inventario.objetos.some(
        (o) => categoriaDe(o) === CAMPOS_DE_PERFIL[chave] && o.nome === perfis[chave] && o.info === 'proxy'
      )
    )
    .map((chave) => ({ campo: `perfis.${chave}`, nomes: [perfis[chave]] }));
  if (!campos.length) return;
  const itens = campos.flatMap((c) => c.nomes).join(', ');
  throw new HttpError(400, 'tarefas.perfilProxy', 'perfil_proxy', { itens }, { campos });
}

/** 400 `objeto_inexistente` com `campos: [{ campo, nomes }]` se algum nome não existe. */
export function conferirRegra(input, inventario) {
  const faltando = nomesForaDoInventario(input, inventario);
  if (!faltando.length) return;
  const itens = faltando.flatMap((f) => f.nomes).join(', ');
  throw new HttpError(400, 'tarefas.objetoInexistente', 'objeto_inexistente', { itens }, { campos: faltando });
}

/**
 * O nome da regra está livre na localidade? `{ livre, motivo? }`, sem diferenciar maiúsculas:
 * - `firewall`: está na lista importada (`localidades.regras_nomes`) ou é de um chamado de regra CONCLUÍDO depois da
 *   última importação (`created_at > importado_em`; sem importação, qualquer concluído): já aplicado, mas ainda fora
 *   da lista importada. Concluídos anteriores à importação valem pela lista (se a regra saiu do firewall, o nome
 *   volta a estar livre). Decisão do Victor em 06/12;
 * - `chamado`: é de um chamado de regra aberto, em andamento ou aguardando o cliente.
 * Cancelados não contam. `empresa` = a Administradora (dona da localidade).
 */
export async function situacaoDoNomeRegra({ empresa, localidade, nome }) {
  const alvo = normalizarNome(nome);
  if (!alvo) return { livre: true };

  const [loc, tarefas] = await Promise.all([
    supabase
      .from('localidades')
      .select('id, regras_nomes, importado_em')
      .eq('empresa', empresa)
      .eq('nome', localidade)
      .maybeSingle(),
    // tasks.nome é legível: o filtro fica no banco (ilike sem curingas = igualdade sem diferenciar maiúsculas).
    supabase
      .from('tasks')
      .select('id, status, created_at')
      .eq('empresa_destino_uuid', empresa)
      .eq('localidade', localidade)
      .eq('type', 'regrafw')
      .in('status', [...STATUS_EM_ABERTO, 'concluido'])
      .ilike('nome', escaparLike(String(nome).trim())),
  ]);
  if (loc.error) throw falhaNoBanco('Erro ao ler a localidade', loc.error);
  if (tarefas.error) throw falhaNoBanco('Erro ao conferir o nome da regra', tarefas.error);

  // A lista importada vem cifrada: decifra e compara em memória (uma lista por localidade, poucos KB).
  const regras = lerLista(loc.data ? decifrarLinha('localidades', loc.data).regras_nomes : null);
  if (regras.some((r) => normalizarNome(r) === alvo)) return { livre: false, motivo: 'firewall' };

  const linhas = tarefas.data ?? [];
  const importadoEm = loc.data?.importado_em ? new Date(loc.data.importado_em).getTime() : null;
  const concluidoDepois = (t) =>
    t.status === 'concluido' && (importadoEm === null || new Date(t.created_at).getTime() > importadoEm);
  if (linhas.some(concluidoDepois)) return { livre: false, motivo: 'firewall' };
  const abertos = linhas.filter((t) => t.status !== 'concluido');
  if (abertos.length) return { livre: false, motivo: 'chamado' };
  return { livre: true };
}

function lerLista(json) {
  if (!json) return [];
  try {
    const lista = JSON.parse(json);
    return Array.isArray(lista) ? lista : [];
  } catch {
    return [];
  }
}

/**
 * Tipos de chamado (`tasks.type`) de cada espaço de nomes de objeto (7b): endereço = IP/sub-rede, FQDN, MAC e grupo de
 * endereços (address + addrgrp) e, desde o NAT (023), VIP; IP pool tem o próprio; serviço = serviço e grupo de serviços (service custom + service group).
 */
export const TIPOS_DO_ESPACO = Object.freeze({
  endereco: Object.freeze(['ip', 'fqdn', 'mac', 'addressGroup', 'vip']),
  servico: Object.freeze(['servico', 'grupoServico']),
  ippool: Object.freeze(['ippool']),
});

/** Espaço de nomes do tipo de objeto pedido (`formType`). */
export const espacoDoTipo = (formType) =>
  Object.keys(TIPOS_DO_ESPACO).find((espaco) => TIPOS_DO_ESPACO[espaco].includes(formType)) ?? 'endereco';

/**
 * O nome de objeto está livre no espaço da localidade? `{ livre, motivo? }`, sem diferenciar maiúsculas (7b):
 * - no inventário da localidade, no MESMO espaço (o que veio da importação e os objetos de chamados ainda não concluídos,
 *   que entram no inventário na abertura). `motivo`: `chamado` se o objeto é de um chamado (`origem = 'tarefa'`), senão
 *   `firewall`;
 * - ou é o `nome` de um chamado do mesmo espaço na localidade, aberto, em andamento ou aguardando o cliente (`chamado`;
 *   cobre o objeto que não entrou no inventário).
 * O inventário é cifrado e o `nome_hash` é exato: os nomes do espaço são decifrados e comparados em memória.
 * `objetos`: o inventário já carregado (createObjeto), para não ler duas vezes.
 */
export async function situacaoDoNomeObjeto({ empresa, localidade, nome, espaco, objetos }) {
  const alvo = normalizarNome(nome);
  if (!alvo) return { livre: true };

  const [inventario, tarefas] = await Promise.all([
    objetos ?? carregarObjetos(empresa, localidade),
    supabase
      .from('tasks')
      .select('id')
      .eq('empresa_destino_uuid', empresa)
      .eq('localidade', localidade)
      .in('type', [...TIPOS_DO_ESPACO[espaco]])
      .in('status', STATUS_EM_ABERTO)
      .ilike('nome', escaparLike(String(nome).trim()))
      .limit(1),
  ]);
  if (tarefas.error) throw falhaNoBanco('Erro ao conferir o nome do objeto', tarefas.error);

  const iguais = inventario.filter((o) => espacoDe(categoriaDe(o)) === espaco && normalizarNome(o.nome) === alvo);
  if (iguais.some((o) => o.origem !== 'tarefa')) return { livre: false, motivo: 'firewall' };
  if (iguais.length || tarefas.data?.length) return { livre: false, motivo: 'chamado' };
  return { livre: true };
}

/** Verificadores por espaço de nomes (`tasks.verificarNome`). */
export const VERIFICADORES_DE_NOME = {
  regra: situacaoDoNomeRegra,
  endereco: (args) => situacaoDoNomeObjeto({ ...args, espaco: 'endereco' }),
  servico: (args) => situacaoDoNomeObjeto({ ...args, espaco: 'servico' }),
  ippool: (args) => situacaoDoNomeObjeto({ ...args, espaco: 'ippool' }),
};

export const ESPACOS_DE_NOME = Object.keys(VERIFICADORES_DE_NOME);

/**
 * 409 `nome_duplicado` com o `motivo`. Regra: mensagem conforme o motivo; objeto (`endereco`/`servico`): uma só,
 * "Já existe um objeto com este nome neste firewall."
 */
export function exigirNomeLivre(situacao, espaco = 'regra') {
  if (situacao.livre) return;
  const chave =
    espaco !== 'regra'
      ? 'tarefas.nomeObjetoDuplicado'
      : situacao.motivo === 'chamado'
        ? 'tarefas.nomeRegraChamado'
        : 'tarefas.nomeRegraFirewall';
  throw new HttpError(409, chave, 'nome_duplicado', undefined, { motivo: situacao.motivo });
}

/** Grupo → categorias que os membros podem ter (as mesmas do formulário). */
const MEMBROS_ACEITOS = {
  addressGroup: ehEndereco,
  grupoServico: ehServico,
};

/**
 * Os membros de um grupo de endereços ou de serviços existem no inventário da localidade (comparação exata, como na
 * regra)? Senão 400 `objeto_inexistente` com `campos: [{ campo: 'membros', nomes }]`.
 */
export function conferirMembros({ formType, membros }, objetos) {
  const aceita = MEMBROS_ACEITOS[formType];
  if (!aceita) return;
  const validos = new Set(objetos.filter(aceita).map((o) => o.nome));
  const nomes = [...new Set(separarLista(membros).filter((nome) => !validos.has(nome)))];
  if (!nomes.length) return;
  throw new HttpError(
    400,
    'tarefas.objetoInexistente',
    'objeto_inexistente',
    { itens: nomes.join(', ') },
    { campos: [{ campo: 'membros', nomes }] }
  );
}

/* ------------------------------------------------------------------ */
/* T1 fase 2: dependência de objeto pendente                           */
/* ------------------------------------------------------------------ */

/**
 * Campos de cada tipo de chamado que podem usar um objeto PEDIDO pelo iSendIt (e o que eles aceitam). Usuários, grupos de
 * usuário, interfaces e perfis não são pedidos pelo iSendIt: nunca geram dependência.
 */
const CAMPOS_COM_DEPENDENCIA = {
  regrafw: [
    { campo: 'objetoorigem', aceita: ehEndereco },
    { campo: 'objetodestino', aceita: (o) => ehEndereco(o) || ehVip(o) },
    // `unico`: um nome só (não é lista).
    { campo: 'natPool', aceita: ehPool, unico: true },
    { campo: 'porta', aceita: ehServico },
  ],
  addressGroup: [{ campo: 'membros', aceita: ehEndereco }],
  grupoServico: [{ campo: 'membros', aceita: ehServico }],
};

/** Tipos de chamado que podem depender de outro (regra e grupos). */
export const TIPOS_COM_DEPENDENCIA = Object.freeze(Object.keys(CAMPOS_COM_DEPENDENCIA));

/**
 * Chamados de objeto dos quais o chamado novo depende: os nomes usados (comparação exata, como a conferência do
 * inventário) que estão no inventário com `origem = 'tarefa'`. O banco (criar_chamado) confere que cada um é da mesma
 * Administradora e localidade e ainda não está concluído; o resto é descartado lá.
 */
export function dependenciasCandidatas(type, input, objetos) {
  const campos = CAMPOS_COM_DEPENDENCIA[type];
  if (!campos) return [];
  const ids = new Set();
  for (const { campo, aceita, unico } of campos) {
    const nomes = new Set(unico ? [input[campo]].filter(Boolean) : separarLista(input[campo]));
    for (const o of objetos) {
      if (o.origem === 'tarefa' && o.tarefa_id != null && aceita(o) && nomes.has(o.nome)) ids.add(Number(o.tarefa_id));
    }
  }
  return [...ids];
}

const COLUNAS_DA_DEPENDENCIA = 'id, numero, nome, type, status';
const resumoDaTarefa = ({ id, numero, nome, type, status }) => ({
  id,
  numero: numero ?? null,
  nome: nome ?? '',
  type,
  status,
});
const porNumero = (a, b) => (a.numero ?? 0) - (b.numero ?? 0) || a.id - b.id;

/**
 * Dependências dos chamados `ids`: `Map(tarefa_id → [{ id, numero, nome, type, status }])`, com DUAS consultas (as linhas
 * de tarefa_dependencias e os chamados referidos), sem N+1. Os ids vêm de chamados que a sessão já pode ver; os
 * referidos foram conferidos na criação (mesma Administradora e localidade).
 */
export async function dependenciasDos(ids) {
  const mapa = new Map(ids.map((id) => [Number(id), []]));
  if (!ids.length) return mapa;
  const { data: linhas, error } = await supabase
    .from('tarefa_dependencias')
    .select('tarefa_id, depende_de')
    .in('tarefa_id', ids);
  if (error) throw falhaNoBanco('Erro ao ler as dependências', error);
  if (!linhas?.length) return mapa;
  const referidas = await tarefasPorId(linhas.map((l) => l.depende_de));
  for (const l of linhas) {
    // Sem a linha do chamado referido (não deveria acontecer: FK restrict) = pendente, por segurança.
    const t = referidas.get(Number(l.depende_de)) ?? {
      id: Number(l.depende_de),
      numero: null,
      nome: '',
      type: null,
      status: null,
    };
    mapa.get(Number(l.tarefa_id))?.push(t);
  }
  for (const lista of mapa.values()) lista.sort(porNumero);
  return mapa;
}

/** Chamados que dependem do chamado `id` (o detalhe de um chamado de objeto): `[{ id, numero, nome, type, status }]`. */
export async function dependentesDo(id) {
  const { data: linhas, error } = await supabase.from('tarefa_dependencias').select('tarefa_id').eq('depende_de', id);
  if (error) throw falhaNoBanco('Erro ao ler os dependentes', error);
  if (!linhas?.length) return [];
  const tarefas = await tarefasPorId(linhas.map((l) => l.tarefa_id));
  return [...tarefas.values()].sort(porNumero);
}

async function tarefasPorId(ids) {
  const unicos = [...new Set(ids.map(Number))];
  if (!unicos.length) return new Map();
  const { data, error } = await supabase.from('tasks').select(COLUNAS_DA_DEPENDENCIA).in('id', unicos);
  if (error) throw falhaNoBanco('Erro ao ler os chamados das dependências', error);
  return new Map((data ?? []).map((t) => [Number(t.id), resumoDaTarefa(t)]));
}

/** Bloqueado = alguma dependência cujo chamado não está concluído (aberto, em andamento, aguardando ou cancelado). */
export const estaBloqueado = (dependencias) => (dependencias ?? []).some((d) => d.status !== 'concluido');
