/*
 * Apelidos do "Pedir com IA" (migration 025): "ERP" = `SRV-TOTVS-01`, por localidade. Só entram quando a pessoa pede.
 * Apontam para o NOME do objeto (a importação recria os objetos). Nunca vão para a IA.
 */
import { z } from 'zod';
import { exigirLocalidade } from '../acesso.js';
import { indiceApelido, paraGravar } from '../campos-cifrados.js';
import { criptoPadrao } from '../cripto.js';
import { HttpError } from '../http.js';
import { m } from '../i18n.js';
import { carregarInventario } from '../regra-inventario.js';
import { falhaNoBanco, supabase } from '../supabase.js';
import { chave, texto } from '../validar.js';
import { alvoExiste } from './casar.js';
import { lerApelidos } from './conversa.js';
import { lerTermo, normalizarTermo } from './termos.js';

export const MAX_APELIDOS = 200;
const TIPOS = ['endereco', 'servico', 'interface', 'usuario', 'grupo_usuario'];

const comum = { papeis: ['filha'], perfis: ['admin', 'analista'] };

/** Apelido é uma palavra da pessoa: `*`, IP, MAC, e-mail e domínio já são o próprio valor. */
const termoValido = (termo) => lerTermo(termo).tipo === 'texto' && normalizarTermo(termo).length >= 2;

const doMesmoTermo = (consulta, { localidadeId, tipo, termoHash }) =>
  consulta.eq('localidade_id', localidadeId).eq('tipo', tipo).eq('termo_hash', termoHash);

/** Troca o alvo de um termo que já existe. false se ele não existe. */
async function trocarAlvo(chaves, linha) {
  const { data, error } = await doMesmoTermo(supabase.from('ia_apelidos').update(linha), chaves).select('id');
  if (error) throw falhaNoBanco('Erro ao salvar o apelido', error);
  return data.length > 0;
}

async function criarApelido(chaves, linha) {
  const { count, error: erroDaConta } = await supabase
    .from('ia_apelidos')
    .select('id', { count: 'exact', head: true })
    .eq('localidade_id', chaves.localidadeId);
  if (erroDaConta) throw falhaNoBanco('Erro ao contar os apelidos', erroDaConta);
  if (count >= MAX_APELIDOS) {
    throw new HttpError(422, 'ia.limiteApelidos', 'limite_apelidos', { max: MAX_APELIDOS });
  }
  const { error } = await supabase
    .from('ia_apelidos')
    .insert({ ...linha, localidade_id: chaves.localidadeId, tipo: chaves.tipo, termo_hash: chaves.termoHash });
  // Outra pessoa salvou o mesmo termo agora mesmo: vale o último.
  if (error?.code === '23505') await trocarAlvo(chaves, linha);
  else if (error) throw falhaNoBanco('Erro ao salvar o apelido', error);
}

export const apelidosActions = {
  salvarApelidoIa: {
    ...comum,
    schema: z.object({
      localidade: chave('localidade'),
      tipo: z.enum(TIPOS, { error: m('validacao.tipoApelido') }),
      termo: texto('apelido', { max: 100, linha: true }).refine(termoValido, m('validacao.apelido')),
      alvo: texto('alvoApelido', { linha: true }),
    }),
    run: async ({ input, sessao, t }) => {
      const { localidade, tipo, termo, alvo } = input;
      const localidadeId = await exigirLocalidade(sessao, localidade);
      if (!alvoExiste(tipo, alvo, await carregarInventario(sessao.pai, localidade))) {
        const campos = [{ campo: 'alvo', nomes: [alvo] }];
        throw new HttpError(400, 'tarefas.objetoInexistente', 'objeto_inexistente', { itens: alvo }, { campos });
      }
      const chaves = { localidadeId, tipo, termoHash: indiceApelido(criptoPadrao, sessao.pai, tipo, termo) };
      const linha = await paraGravar(supabase, 'ia_apelidos', { termo, alvo, criado_por: sessao.usuario });
      if (!(await trocarAlvo(chaves, linha))) await criarApelido(chaves, linha);
      return { message: t('ia.apelidoSalvo', { termo, alvo }) };
    },
  },

  listarApelidosIa: {
    ...comum,
    schema: z.object({ localidade: chave('localidade') }),
    run: async ({ input, sessao }) => {
      const localidadeId = await exigirLocalidade(sessao, input.localidade);
      const [apelidos, inventario] = await Promise.all([
        lerApelidos(localidadeId),
        carregarInventario(sessao.pai, input.localidade),
      ]);
      return apelidos
        .map(({ id, tipo, termo, alvo }) => ({ id, tipo, termo, alvo, existe: alvoExiste(tipo, alvo, inventario) }))
        .sort((a, b) => a.termo.localeCompare(b.termo));
    },
  },

  excluirApelidoIa: {
    ...comum,
    schema: z.object({
      localidade: chave('localidade'),
      id: z.coerce.number({ error: m('validacao.apelidoInvalido') }).int(m('validacao.apelidoInvalido')),
    }),
    run: async ({ input, sessao, t }) => {
      const localidadeId = await exigirLocalidade(sessao, input.localidade);
      const { data, error } = await supabase
        .from('ia_apelidos')
        .delete()
        .eq('id', input.id)
        .eq('localidade_id', localidadeId)
        .select('id');
      if (error) throw falhaNoBanco('Erro ao excluir o apelido', error);
      if (!data?.length) throw new HttpError(404, 'ia.apelidoNaoEncontrado', 'nao_encontrada');
      return { message: t('ia.apelidoExcluido') };
    },
  },
};
