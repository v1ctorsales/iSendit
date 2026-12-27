import { navegadorDaRequisicao, paisDaRequisicao } from './requisicao.js';
import { emSegundoPlano } from './segundo-plano.js';
import { supabase } from './supabase.js';

async function gravar({ usuario, tipo, req }) {
  try {
    const { error } = await supabase.rpc('registrar_evento_seguranca', {
      p_usuario: usuario,
      p_tipo: tipo,
      p_navegador: navegadorDaRequisicao(req),
      p_pais: paisDaRequisicao(req),
    });
    if (error) console.error(`[seguranca] evento ${tipo} não gravado (${error.code || 'sem código'})`);
  } catch (err) {
    console.error(`[seguranca] evento ${tipo} não gravado (${err?.name || 'erro'})`);
  }
}

/**
 * Atividade recente (migration 022): grava um evento do usuário (`login`, `senha_alterada`, `senha_redefinida`,
 * `sessoes_encerradas` e os `mfa_*` da verificação em duas etapas), com o navegador resumido e o país. O IP não é gravado. Depois da resposta; nunca lança.
 */
export const registrarEvento = (evento) => emSegundoPlano(gravar(evento));
