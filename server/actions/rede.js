import { z } from 'zod';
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

async function contar(tabela, filtros) {
  let q = supabase.from(tabela).select('id').limit(1);
  for (const [coluna, valor] of Object.entries(filtros)) q = q.eq(coluna, valor);
  const { data, error } = await q;
  if (error) throw falhaNoBanco(`Erro ao consultar ${tabela}`, error);
  return data?.length ?? 0;
}

/**
 * Erros de negócio das funções SQL (supabase/migrations/004_funcoes.sql) e do UNIQUE de localidades
 * viram HttpError; o resto vira 500 sem detalhe (falhaNoBanco).
 */
function erroDoBanco(contexto, error) {
  if (error?.code === 'IS404') return new HttpError(404, 'rede.localidadeNaoEncontrada', 'nao_encontrada');
  if (error?.code === 'IS409' || error?.code === '23505') {
    return new HttpError(409, 'rede.localidadeDuplicada', 'duplicado');
  }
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
  list: {
    papeis: ['pai', 'filha'],
    run: async ({ sessao }) => {
      const { data, error } = await supabase.from('localidades').select('nome').eq('empresa', empresaDona(sessao));
      if (error) throw falhaNoBanco('Erro ao buscar localidades', error);
      return data ?? [];
    },
  },

  create: {
    papeis: ['pai'],
    schema: z.object({ nome: texto('nomeLocalidade') }),
    run: async ({ input, sessao, t }) => {
      // O UNIQUE (empresa, nome) do banco garante a unicidade (23505 → 409), sem consulta antes.
      const { error } = await supabase.from('localidades').insert([{ nome: input.nome, empresa: sessao.sub }]);
      if (error) throw erroDoBanco('Erro ao criar localidade', error);
      return { success: true, message: t('rede.localidadeCriada') };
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

      // Uma ida ao banco, numa transação (B12): se algo falhar, nada muda. A função confere que a
      // localidade é desta empresa (404 se não: S3) e mantém os objetos de tarefas ainda abertas (B14).
      const total = await rpc(
        'importar_config',
        {
          p_empresa: sessao.sub,
          p_localidade: input.localidade,
          p_interfaces: interfaces.map((nome) => ({ nome })),
          p_objetos: objetos,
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
    schema: z.object({ localidade: nomeLocalidade() }),
    run: async ({ input, sessao }) => {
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
    schema: z.object({ localidade: nomeLocalidade() }),
    run: async ({ input, sessao }) => {
      const { data, error } = await supabase
        .from('objetos')
        .select('nome, info')
        .eq('empresa', empresaDona(sessao))
        .eq('localidade', input.localidade);
      if (error) throw falhaNoBanco('Erro ao buscar objetos', error);
      return data ?? [];
    },
  },
};
