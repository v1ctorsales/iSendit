/**
 * T0 fase 2: a regra só com o que existe no firewall.
 *
 * - `carregarInventario`: interfaces e objetos da localidade (uma consulta cada, objetos decifrados).
 * - `conferirRegra`: cada nome enviado tem que existir no inventário do campo (tabela abaixo); 409
 *   `inventario_desatualizado` numa localidade sem serviços (importada antes da 016) e 400 `objeto_inexistente`.
 * - `VERIFICADORES_DE_NOME`: o nome está livre? (`tasks.verificarNome`, `createRegra` e `createObjeto`). Por espaço:
 *   `regra`, `endereco` (address e addrgrp) e `servico` (service custom e service group) (fase 3).
 * - `conferirMembros` (fase 3): os membros de um grupo de endereços ou de serviços existem no inventário.
 *
 * Comparação de existência EXATA (o FortiOS diferencia maiúsculas em nomes de objeto). Nomes NOVOS (regra e objeto),
 * sem diferenciar maiúsculas (o FortiOS recusa a duplicata assim). Nunca loga nomes.
 */
import { decifrarLinha, decifrarLinhas } from './campos-cifrados.js';
import { CATEGORIA_PADRAO, espacoDe } from './fortios/inventario.js';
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
const ehServico = (o) => ['servico', 'grupo_servico'].includes(categoriaDe(o));

/** Campo do payload → o que ele aceita (o mesmo mapa do formulário). */
const CAMPOS_DE_OBJETO = [
  { campo: 'objetoorigem', aceita: ehEndereco },
  // Destino sem MAC (contrato: objetos com `set macaddr` não aparecem como destino).
  { campo: 'objetodestino', aceita: (o) => ehEndereco(o) && !temMac(o) },
  { campo: 'porta', aceita: ehServico },
  { campo: 'objetouser', aceita: (o) => categoriaDe(o) === 'usuario' },
  { campo: 'objetogrupo', aceita: (o) => categoriaDe(o) === 'grupo_usuario' },
];

const CAMPOS_DE_INTERFACE = ['interfaceOrigem', 'interfaceDestino'];

/** `%`, `_` e `\` literais no ilike. */
const escaparLike = (s) => String(s).replace(/[\\%_]/g, (c) => `\\${c}`);

const normalizarNome = (s) =>
  String(s ?? '')
    .trim()
    .toLowerCase();

/** Objetos da localidade decifrados (`{ nome, info, categoria, origem }`), numa consulta. */
export async function carregarObjetos(empresa, localidade) {
  const { data, error } = await supabase
    .from('objetos')
    .select('id, nome, info, categoria, origem')
    .eq('empresa', empresa)
    .eq('localidade', localidade);
  if (error) throw falhaNoBanco('Erro ao ler os objetos da localidade', error);
  return decifrarLinhas('objetos', data ?? []);
}

/** Interfaces (nomes, com o alias como foi gravado) e objetos decifrados (`{ nome, info, categoria }`). */
export async function carregarInventario(empresa, localidade) {
  const [ifs, objetos] = await Promise.all([
    supabase.from('interfaces').select('id, nome').eq('empresa', empresa).eq('localidade', localidade),
    carregarObjetos(empresa, localidade),
  ]);
  if (ifs.error) throw falhaNoBanco('Erro ao ler as interfaces da localidade', ifs.error);
  return { interfaces: (ifs.data ?? []).map((i) => i.nome), objetos };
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

  const interfaces = new Set([INTERFACE_SEMPRE, ...inventario.interfaces.map(cleanAlias)]);
  for (const campo of CAMPOS_DE_INTERFACE) {
    const nome = cleanAlias(input[campo] ?? '');
    if (nome && !interfaces.has(nome)) faltando.push({ campo, nomes: [nome] });
  }

  for (const { campo, aceita } of CAMPOS_DE_OBJETO) {
    const validos = new Set(inventario.objetos.filter(aceita).map((o) => o.nome));
    const nomes = separarLista(input[campo]).filter((nome) => !validos.has(nome));
    if (nomes.length) faltando.push({ campo, nomes: [...new Set(nomes)] });
  }
  return faltando;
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
 * endereços (address + addrgrp); serviço = serviço e grupo de serviços (service custom + service group).
 */
export const TIPOS_DO_ESPACO = Object.freeze({
  endereco: Object.freeze(['ip', 'fqdn', 'mac', 'addressGroup']),
  servico: Object.freeze(['servico', 'grupoServico']),
});

/** Espaço de nomes do tipo de objeto pedido (`formType`). */
export const espacoDoTipo = (formType) => (TIPOS_DO_ESPACO.servico.includes(formType) ? 'servico' : 'endereco');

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
