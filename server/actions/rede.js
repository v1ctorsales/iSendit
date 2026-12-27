import { z } from 'zod';
import { exigirLocalidade } from '../acesso.js';
import { cifrarLinha, decifrarLinhas, garantirObjetosCifrados } from '../campos-cifrados.js';
import { conferirImpressoes } from '../cripto.js';
import { empresaDona } from '../empresa.js';
import { HttpError } from '../http.js';
import { CATEGORIAS, CATEGORIAS_DE_PERFIL, lerDetalhes } from '../fortios/inventario.js';
import { CATEGORIAS_DE_NAT, descricaoDeNat, natParaResposta } from '../fortios/nat.js';
import { parseFortigateConfig } from '../fortios/parser.js';
import { cleanAlias } from '../fortios/script.js';
import { m } from '../i18n.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { chave, texto } from '../validar.js';

/** Limite do arquivo importado. O corpo de uma função na Vercel aceita até 4,5 MB. */
export const IMPORT_MAX_BYTES = 4 * 1024 * 1024;

const nomeLocalidade = (rotulo = 'localidade') => chave(rotulo);
const nomeInterface = (rotulo = 'nomeInterface') => chave(rotulo);

/**
 * Uuid da empresa Filha (create/update). Só formato aqui (`z.guid()`: qualquer uuid 8-4-4-4-12); a função SQL confere
 * que é Filha da Pai da sessão (senão IS422 → 400 filha_invalida). Ausente ou malformado: 400 "Escolha a empresa Filha".
 */
const uuidFilha = z.guid({ error: m('validacao.filhaObrigatoria') }).transform((v) => v.toLowerCase());

/** Lista guardada como JSON cifrado (interfaces.membros, localidades.regras_nomes), já decifrada → array de textos. */
function lerLista(json) {
  if (!json) return [];
  try {
    const lista = JSON.parse(json);
    return Array.isArray(lista) ? lista.filter((x) => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

async function contar(tabela, filtros) {
  let q = supabase.from(tabela).select('id').limit(1);
  for (const [coluna, valor] of Object.entries(filtros)) q = q.eq(coluna, valor);
  const { data, error } = await q;
  if (error) throw falhaNoBanco(`Erro ao consultar ${tabela}`, error);
  return data?.length ?? 0;
}

/**
 * Erros de negócio das funções SQL (supabase/migrations/004_funcoes.sql e 008_localidade_uma_filha.sql) e do
 * UNIQUE de localidades viram HttpError; o resto vira 500 sem detalhe (falhaNoBanco).
 */
function erroDoBanco(contexto, error) {
  if (error?.code === 'IS404') return new HttpError(404, 'rede.localidadeNaoEncontrada', 'nao_encontrada');
  if (error?.code === 'IS409' || error?.code === '23505') {
    return new HttpError(409, 'rede.localidadeDuplicada', 'duplicado');
  }
  if (error?.code === 'IS422') return new HttpError(400, 'rede.filhaInvalida', 'filha_invalida');
  return falhaNoBanco(contexto, error);
}

/** Chama uma função SQL (uma transação só) e devolve o resultado. */
async function rpc(nome, args, contexto) {
  const { data, error } = await supabase.rpc(nome, args);
  if (error) throw erroDoBanco(contexto, error);
  return data ?? {};
}

/* ------------------------------------------------------------------ */
/* Localidades                                                         */
/* ------------------------------------------------------------------ */

export const localidadesActions = {
  /**
   * Pai: todas as localidades, por nome, com a Filha de cada uma: [{ nome, filha: { uuid, nome } | null }].
   *   O nome da Filha vem de uma consulta só às Filhas da Pai, em paralelo (sem N+1).
   * Filha: só as dela (`filha_uuid = sub`): [{ nome }] (nunca ids nem a Filha).
   */
  list: {
    papeis: ['pai', 'filha'],
    // Leitura de apoio aos formulários e filtros: o Analista também (as escritas ficam no perfil padrão, só admin).
    perfis: ['admin', 'analista'],
    run: async ({ sessao }) => {
      if (sessao.papel !== 'pai') {
        const { data, error } = await supabase
          .from('localidades')
          .select('nome')
          .eq('empresa', empresaDona(sessao))
          .eq('filha_uuid', sessao.sub)
          .order('nome', { ascending: true });
        if (error) throw falhaNoBanco('Erro ao buscar localidades', error);
        return (data ?? []).map((l) => ({ nome: l.nome }));
      }

      const [locs, filhas] = await Promise.all([
        supabase
          .from('localidades')
          .select('nome, filha_uuid')
          .eq('empresa', sessao.sub)
          .order('nome', { ascending: true }),
        supabase.from('empresas').select('uuid, nome').eq('empresaPai_uuid', sessao.sub),
      ]);
      if (locs.error) throw falhaNoBanco('Erro ao buscar localidades', locs.error);
      if (filhas.error) throw falhaNoBanco('Erro ao buscar as empresas filhas', filhas.error);
      const nomes = new Map((filhas.data ?? []).map((f) => [f.uuid, f.nome ?? null]));
      return (locs.data ?? []).map((l) => ({
        nome: l.nome,
        filha: l.filha_uuid ? { uuid: l.filha_uuid, nome: nomes.get(l.filha_uuid) ?? null } : null,
      }));
    },
  },

  create: {
    papeis: ['pai'],
    schema: z.object({ nome: texto('nomeLocalidade'), filha: uuidFilha }),
    run: async ({ input, sessao, t }) => {
      // Filha de outra Pai (ou uma Pai): IS422, nada é criado. Nome repetido: 409.
      await rpc(
        'criar_localidade',
        { p_pai: sessao.sub, p_nome: input.nome, p_filha: input.filha },
        'Erro ao criar localidade'
      );
      return { success: true, message: t('rede.localidadeCriada') };
    },
  },

  /**
   * Nome e Filha num salvar só (uma transação, `atualizar_localidade`): se o nome muda, interfaces, objetos e tarefas
   * acompanham (como o rename). Trocar a Filha tira o acesso da anterior na hora; as tarefas dela continuam no histórico.
   */
  update: {
    papeis: ['pai'],
    schema: z.object({ nome: nomeLocalidade(), novoNome: texto('novoNome'), filha: uuidFilha }),
    run: async ({ input, sessao, t }) => {
      const r = await rpc(
        'atualizar_localidade',
        { p_pai: sessao.sub, p_nome: input.nome, p_novo_nome: input.novoNome, p_filha: input.filha },
        'Erro ao atualizar localidade'
      );
      return {
        message: t('rede.localidadeAtualizada'),
        nome: r.nome ?? input.novoNome,
        filha: r.filha_uuid ?? input.filha,
        filhaAnterior: r.filha_anterior ?? null,
        interfaces: r.interfaces ?? 0,
        objetos: r.objetos ?? 0,
        tarefas: r.tarefas ?? 0,
      };
    },
  },

  rename: {
    papeis: ['pai'],
    schema: z.object({ oldName: nomeLocalidade(), newName: texto('novoNome') }),
    run: async ({ input, sessao, t }) => {
      // Uma transação: localidade + interfaces + objetos + tarefas da Pai passam para o nome novo (B7).
      const total = await rpc(
        'renomear_localidade',
        { p_empresa: sessao.sub, p_antigo: input.oldName, p_novo: input.newName },
        'Erro ao renomear localidade'
      );
      return { message: t('rede.localidadeAtualizada'), ...total };
    },
  },

  delete: {
    papeis: ['pai'],
    schema: z.object({ nome: nomeLocalidade() }),
    run: async ({ input, sessao, t }) => {
      // Uma transação: interfaces, objetos e a localidade (B7). As tarefas ficam (histórico com o nome).
      const total = await rpc(
        'excluir_localidade',
        { p_empresa: sessao.sub, p_nome: input.nome },
        'Erro ao excluir localidade'
      );
      return { success: true, message: t('rede.localidadeExcluida'), ...total };
    },
  },

  /**
   * Situação do inventário de uma localidade (T0; a fase 2 usa no formulário de regra): quando foi a última importação
   * e se ela trouxe serviços e nomes de regras (arquivo gerado com os comandos atualizados). Sem nomes nem valores.
   * T1: `ngfwModo` (null = ainda não importada com o TXT da T1) e `temPerfis` (algum perfil de segurança importado).
   */
  inventarioStatus: {
    papeis: ['pai', 'filha'],
    perfis: ['admin', 'analista'],
    schema: z.object({ localidade: nomeLocalidade() }),
    run: async ({ input, sessao }) => {
      await exigirLocalidade(sessao, input.localidade);
      const empresa = empresaDona(sessao);
      const contar = (categorias) =>
        supabase
          .from('objetos')
          .select('id', { count: 'exact', head: true })
          .eq('empresa', empresa)
          .eq('localidade', input.localidade)
          .in('categoria', categorias);
      const [loc, servicos, perfis] = await Promise.all([
        supabase
          .from('localidades')
          .select('importado_em, regras_nomes, ngfw_modo, central_nat, vpn_nomes')
          .eq('empresa', empresa)
          .eq('nome', input.localidade)
          .maybeSingle(),
        contar(['servico', 'grupo_servico']),
        contar([...CATEGORIAS_DE_PERFIL]),
      ]);
      if (loc.error) throw falhaNoBanco('Erro ao ler a localidade', loc.error);
      if (servicos.error) throw falhaNoBanco('Erro ao contar os serviços', servicos.error);
      if (perfis.error) throw falhaNoBanco('Erro ao contar os perfis', perfis.error);
      if (!loc.data) throw new HttpError(404, 'rede.localidadeNaoEncontrada', 'nao_encontrada');
      return {
        importadoEm: loc.data.importado_em ?? null,
        temServicos: (servicos.count ?? 0) > 0,
        // Só se existe (o JSON cifrado nunca é gravado vazio): não precisa decifrar.
        temRegrasNomes: Boolean(loc.data.regras_nomes),
        ngfwModo: loc.data.ngfw_modo ?? null,
        temPerfis: (perfis.count ?? 0) > 0,
        // NAT (023): true | false | null (null = ainda não importada com os comandos novos).
        centralNat: loc.data.central_nat ?? null,
        // VPN (024): a importação sempre grava a lista (cifrada, mesmo vazia); null = importada antes da T2.
        vpnImportada: loc.data.vpn_nomes != null,
      };
    },
  },

  import: {
    papeis: ['pai'],
    schema: z.object({
      localidade: nomeLocalidade(),
      conteudo: z.string({ error: m('validacao.arquivoConteudo') }).min(1, m('validacao.arquivoVazio')),
    }),
    run: async ({ input, sessao, t }) => {
      if (Buffer.byteLength(input.conteudo, 'utf8') > IMPORT_MAX_BYTES) {
        throw new HttpError(413, 'rede.arquivoGrande', 'arquivo_grande');
      }

      // O conteúdo do arquivo nunca vai para log nem para o banco: só o que o parser devolve (sem credenciais).
      const { interfaces, objetos, regras, vpnNomes, contagem, ngfwModo, settingsPresente, centralNat } =
        parseFortigateConfig(input.conteudo);
      if (interfaces.length === 0 && objetos.length === 0 && regras.length === 0) {
        throw new HttpError(400, 'rede.nadaParaImportar', 'vazio');
      }

      // Nome e info dos objetos vão cifrados, com o índice cego (`nome_hash`, por espaço de nomes: 016) para o upsert e
      // a deduplicação. Antes, os objetos legados da localidade (texto puro, sem hash) ganham o hash: assim um objeto de
      // tarefa aberta continua sendo achado e mantido (B14), mesmo antes do backfill.
      await conferirImpressoes(supabase);
      await garantirObjetosCifrados(supabase, sessao.sub, input.localidade);
      const objetosCifrados = objetos.map((o) => {
        const { nome, nome_hash, tipo, info, categoria } = cifrarLinha('objetos', {
          nome: o.nome,
          info: o.info,
          categoria: o.categoria,
          // Coluna antiga, só informativa: endereços como antes, o resto sem.
          tipo: ['endereco', 'grupo_endereco'].includes(o.categoria) ? 'origem/destino' : null,
          empresa: sessao.sub,
        });
        return { nome, nome_hash, tipo, info, categoria };
      });
      // Zona → membros (o arquivo não é guardado: a relação fica gravada aqui) e, no SD-WAN, os detalhes de cada WAN
      // (024), cifrados como JSON. Interface comum e túnel: os dois null.
      const interfacesParaGravar = interfaces.map((i) => ({
        nome: i.nome,
        tipo: i.tipo,
        ...cifrarLinha('interfaces', {
          membros: ['zona', 'sdwan'].includes(i.tipo) ? JSON.stringify(i.membros) : null,
          detalhes: i.tipo === 'sdwan' ? JSON.stringify(i.detalhes) : null,
        }),
      }));
      const regrasNomes = regras.length
        ? cifrarLinha('localidades', { regras_nomes: JSON.stringify(regras) }).regras_nomes
        : null;
      // Sempre preenchido, `[]` inclusive: é o que diz que a localidade foi importada pela T2 (null = antes dela).
      const vpnCifrados = cifrarLinha('localidades', { vpn_nomes: JSON.stringify(vpnNomes) }).vpn_nomes;

      // Uma ida ao banco, numa transação (B12; importar_config_vpn desde a T2, 024): se algo falhar, nada muda. A função
      // confere que a localidade é desta empresa (404 se não: S3) e mantém os objetos e túneis de tarefas ainda abertas
      // (B14; o túnel que já veio no arquivo é trocado pelo do firewall).
      const total = await rpc(
        'importar_config_vpn',
        {
          p_empresa: sessao.sub,
          p_localidade: input.localidade,
          p_interfaces: interfacesParaGravar,
          p_objetos: objetosCifrados,
          p_regras_nomes: regrasNomes,
          // T1: sem `config system settings` no arquivo (ou sem a linha), o padrão do FortiOS (profile-based).
          p_ngfw_modo: ngfwModo,
          p_central_nat: centralNat,
          p_vpn_nomes: vpnCifrados,
        },
        'Erro ao importar o config'
      );

      // Só números: nomes (de usuário, inclusive) não voltam na resposta.
      return {
        success: true,
        message: t('rede.importado'),
        contagem,
        ngfwModo,
        settingsPresente,
        centralNat,
        importadoEm: total.importado_em ?? null,
        objetosDeTarefaMantidos: total.objetos_de_tarefa_mantidos ?? 0,
      };
    },
  },
};

/* ------------------------------------------------------------------ */
/* Interfaces                                                          */
/* ------------------------------------------------------------------ */

/** Nome para comparar com um túnel de chamado: sem o alias, os espaços das pontas e a caixa (o índice único da 024). */
const nomeDeTunel = (nome) => cleanAlias(nome).toLowerCase();

/** Túneis pedidos num chamado de VPN (`origem = 'tarefa'`, 024) nesta localidade. */
async function tuneisDeChamado(empresa, localidade) {
  const { data, error } = await supabase
    .from('interfaces')
    .select('id, nome, origem, tarefa_id')
    .eq('empresa', empresa)
    .eq('localidade', localidade)
    .eq('origem', 'tarefa');
  if (error) throw falhaNoBanco('Erro ao consultar os túneis de chamado', error);
  return data ?? [];
}

/** 409 se a interface `nome` é o túnel de um chamado ainda não concluído: ele muda pelo chamado, não pela lista. */
async function recusarTunelPendente(sessao, tuneis, nome) {
  const pendentes = await chamadosPendentes(
    sessao,
    tuneis.filter((i) => i.nome === nome)
  );
  const [pendente] = pendentes.values();
  if (!pendente) return;
  throw new HttpError(409, 'rede.interfaceDeChamado', 'interface_de_chamado', {
    numero: pendente.numero ?? pendente.tarefaId,
  });
}

export const interfacesActions = {
  list: {
    papeis: ['pai', 'filha'],
    // Leitura de apoio aos formulários e filtros: o Analista também (as escritas ficam no perfil padrão, só admin).
    perfis: ['admin', 'analista'],
    schema: z.object({ localidade: nomeLocalidade() }),
    run: async ({ input, sessao }) => {
      await exigirLocalidade(sessao, input.localidade);
      const { data, error } = await supabase
        .from('interfaces')
        .select('id, nome, tipo, membros, detalhes, origem, tarefa_id')
        .eq('localidade', input.localidade)
        .eq('empresa', empresaDona(sessao))
        .order('id', { ascending: true });
      if (error) throw falhaNoBanco('Erro ao buscar interfaces', error);
      const pendentes = await chamadosPendentes(sessao, data);
      // membros cifrado (016): zona e zona SD-WAN com a lista; interface comum e túnel, []. 024: `detalhes` só nas zonas
      // SD-WAN e `pendente` só no túnel de chamado ainda não concluído.
      return decifrarLinhas('interfaces', data).map((i) => {
        const detalhes = i.tipo === 'sdwan' ? lerDetalhes(i.detalhes) : null;
        const pendente = i.origem === 'tarefa' ? pendentes.get(Number(i.tarefa_id)) : undefined;
        return {
          nome: i.nome,
          tipo: i.tipo ?? 'interface',
          membros: lerLista(i.membros),
          ...(detalhes ? { detalhes } : {}),
          ...(pendente ? { pendente } : {}),
        };
      });
    },
  },

  create: {
    papeis: ['pai'],
    schema: z.object({ localidade: nomeLocalidade(), nome: texto('nomeInterface') }),
    run: async ({ input, sessao, t }) => {
      const empresa = sessao.sub;
      const { nome, localidade } = input;
      const [repetida, tuneis] = await Promise.all([
        contar('interfaces', { empresa, localidade, nome }),
        tuneisDeChamado(empresa, localidade),
      ]);
      if (repetida || tuneis.some((i) => nomeDeTunel(i.nome) === nomeDeTunel(nome))) {
        throw new HttpError(409, 'rede.interfaceDuplicada', 'duplicado');
      }
      const { error } = await supabase.from('interfaces').insert([{ nome, localidade, empresa }]);
      if (error) throw falhaNoBanco('Erro ao criar interface', error);
      return { success: true, message: t('rede.interfaceCriada') };
    },
  },

  rename: {
    papeis: ['pai'],
    schema: z.object({ localidade: nomeLocalidade(), oldName: nomeInterface(), newName: texto('novoNome') }),
    run: async ({ input, sessao, t }) => {
      const empresa = sessao.sub;
      const { localidade, oldName, newName } = input;
      const [repetida, tuneis] = await Promise.all([
        contar('interfaces', { empresa, localidade, nome: newName }),
        tuneisDeChamado(empresa, localidade),
      ]);
      await recusarTunelPendente(sessao, tuneis, oldName);
      if (repetida || tuneis.some((i) => i.nome !== oldName && nomeDeTunel(i.nome) === nomeDeTunel(newName))) {
        throw new HttpError(409, 'rede.interfaceDuplicada', 'duplicado');
      }
      const { data, error } = await supabase
        .from('interfaces')
        .update({ nome: newName })
        .eq('nome', oldName)
        .eq('localidade', localidade)
        .eq('empresa', empresa)
        .select('id');
      if (error) throw falhaNoBanco('Erro ao atualizar interface', error);
      if (!data?.length) throw new HttpError(404, 'rede.interfaceNaoEncontrada', 'nao_encontrada');
      return { message: t('rede.interfaceAtualizada') };
    },
  },

  delete: {
    papeis: ['pai'],
    schema: z.object({ localidade: nomeLocalidade(), nome: nomeInterface() }),
    run: async ({ input, sessao, t }) => {
      await recusarTunelPendente(sessao, await tuneisDeChamado(sessao.sub, input.localidade), input.nome);
      const { error } = await supabase
        .from('interfaces')
        .delete()
        .match({ nome: input.nome, localidade: input.localidade, empresa: sessao.sub });
      if (error) throw falhaNoBanco('Erro ao excluir interface', error);
      return { success: true, message: t('rede.interfaceExcluida') };
    },
  },
};

/* ------------------------------------------------------------------ */
/* Objetos                                                             */
/* ------------------------------------------------------------------ */

/**
 * T1 fase 3: chamados ainda não concluídos dos objetos (e, 024, dos túneis) pedidos pelo iSendIt (`origem = 'tarefa'`), para o selo
 * "Pendente – chamado #N". Uma consulta para a lista inteira (sem N+1), só número e status (nada cifrado), e só chamados
 * da empresa dona (o objeto é dela; o filtro é defesa a mais). Map tarefaId → { tarefaId, numero, status }.
 */
async function chamadosPendentes(sessao, objetos) {
  const ids = [
    ...new Set(objetos.filter((o) => o.origem === 'tarefa' && o.tarefa_id != null).map((o) => Number(o.tarefa_id))),
  ];
  if (!ids.length) return new Map();
  const { data, error } = await supabase
    .from('tasks')
    .select('id, numero, status')
    .eq('empresa_destino_uuid', empresaDona(sessao))
    .in('id', ids);
  if (error) throw falhaNoBanco('Erro ao buscar objetos', error);
  return new Map(
    (data ?? [])
      .filter((t) => t.status !== 'concluido')
      .map((t) => [Number(t.id), { tarefaId: Number(t.id), numero: t.numero ?? null, status: t.status }])
  );
}

export const objetosActions = {
  list: {
    papeis: ['pai', 'filha'],
    // Leitura de apoio aos formulários e filtros: o Analista também (as escritas ficam no perfil padrão, só admin).
    perfis: ['admin', 'analista'],
    schema: z.object({
      localidade: nomeLocalidade(),
      // Opcional (016): só estas categorias (ex.: ['servico', 'grupo_servico'] no campo Serviço da regra).
      categorias: z.array(z.enum(CATEGORIAS)).min(1).max(CATEGORIAS.length).optional(),
    }),
    run: async ({ input, sessao }) => {
      await exigirLocalidade(sessao, input.localidade);
      let q = supabase
        .from('objetos')
        .select('id, nome, info, categoria, origem, tarefa_id')
        .eq('empresa', empresaDona(sessao))
        .eq('localidade', input.localidade);
      if (input.categorias) q = q.in('categoria', [...new Set(input.categorias)]);
      const { data, error } = await q;
      if (error) throw falhaNoBanco('Erro ao buscar objetos', error);
      const pendentes = await chamadosPendentes(sessao, data);
      // nome e info cifrados (010); os legados em texto puro passam como estão.
      return decifrarLinhas('objetos', data).map(({ nome, info, categoria, origem, tarefa_id: tarefaId }) => {
        const pendente = origem === 'tarefa' && tarefaId != null ? pendentes.get(Number(tarefaId)) : undefined;
        // NAT (023): o JSON do inventário nunca sai; `info` é o texto legível e `nat` o que o formulário precisa.
        if (CATEGORIAS_DE_NAT.includes(categoria)) {
          return {
            nome,
            info: descricaoDeNat(categoria, info),
            categoria,
            nat: natParaResposta(categoria, info),
            ...(pendente ? { pendente } : {}),
          };
        }
        // Usuário local: o info é o `set type` do FortiOS (password, ldap…). "type: password" deixa claro que é o tipo de
        // autenticação, não a senha (que nunca é lida).
        const infoVisivel = categoria === 'usuario' && info ? `type: ${info}` : info;
        return { nome, info: infoVisivel, categoria: categoria ?? 'endereco', ...(pendente ? { pendente } : {}) };
      });
    },
  },
};
