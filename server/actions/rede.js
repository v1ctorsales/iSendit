import { z } from 'zod';
import { exigirLocalidade } from '../acesso.js';
import { cifrarLinha, decifrarLinhas, garantirObjetosCifrados } from '../campos-cifrados.js';
import { conferirImpressoes } from '../cripto.js';
import { empresaDona } from '../empresa.js';
import { HttpError } from '../http.js';
import { parseFortigateConfig } from '../fortios/parser.js';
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

      const { interfaces, objetos } = parseFortigateConfig(input.conteudo);
      if (interfaces.length === 0 && objetos.length === 0) {
        throw new HttpError(400, 'rede.nadaParaImportar', 'vazio');
      }

      // Nome e info dos objetos vão cifrados, com o índice cego (`nome_hash`) para o upsert e a deduplicação (010).
      // Antes, os objetos legados da localidade (texto puro, sem hash) ganham o hash: assim um objeto de tarefa aberta
      // continua sendo achado e mantido (B14), mesmo antes do backfill.
      await conferirImpressoes(supabase);
      await garantirObjetosCifrados(supabase, sessao.sub, input.localidade);
      const objetosCifrados = objetos.map((o) => {
        const { nome, nome_hash, tipo, info } = cifrarLinha('objetos', { ...o, empresa: sessao.sub });
        return { nome, nome_hash, tipo, info };
      });

      // Uma ida ao banco, numa transação (B12): se algo falhar, nada muda. A função confere que a
      // localidade é desta empresa (404 se não: S3) e mantém os objetos de tarefas ainda abertas (B14).
      const total = await rpc(
        'importar_config_cifrado',
        {
          p_empresa: sessao.sub,
          p_localidade: input.localidade,
          p_interfaces: interfaces.map((nome) => ({ nome })),
          p_objetos: objetosCifrados,
        },
        'Erro ao importar o config'
      );

      return {
        success: true,
        message: t('rede.importado'),
        interfaces,
        objetos: objetos.map((o) => o.nome),
        objetosDeTarefaMantidos: total.objetos_de_tarefa_mantidos ?? 0,
      };
    },
  },
};

/* ------------------------------------------------------------------ */
/* Interfaces                                                          */
/* ------------------------------------------------------------------ */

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
        .select('nome, created_at')
        .eq('localidade', input.localidade)
        .eq('empresa', empresaDona(sessao));
      if (error) throw falhaNoBanco('Erro ao buscar interfaces', error);
      return data ?? [];
    },
  },

  create: {
    papeis: ['pai'],
    schema: z.object({ localidade: nomeLocalidade(), nome: texto('nomeInterface') }),
    run: async ({ input, sessao, t }) => {
      const empresa = sessao.sub;
      const { nome, localidade } = input;
      if (await contar('interfaces', { empresa, localidade, nome })) {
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
      if (await contar('interfaces', { empresa, localidade, nome: newName })) {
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

export const objetosActions = {
  list: {
    papeis: ['pai', 'filha'],
    // Leitura de apoio aos formulários e filtros: o Analista também (as escritas ficam no perfil padrão, só admin).
    perfis: ['admin', 'analista'],
    schema: z.object({ localidade: nomeLocalidade() }),
    run: async ({ input, sessao }) => {
      await exigirLocalidade(sessao, input.localidade);
      const { data, error } = await supabase
        .from('objetos')
        .select('id, nome, info')
        .eq('empresa', empresaDona(sessao))
        .eq('localidade', input.localidade);
      if (error) throw falhaNoBanco('Erro ao buscar objetos', error);
      // nome e info cifrados (010); os legados em texto puro passam como estão.
      return decifrarLinhas('objetos', data).map(({ nome, info }) => ({ nome, info }));
    },
  },
};
