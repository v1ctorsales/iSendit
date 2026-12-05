import { HttpError } from './http.js';

/*
 * Estado da conta (migration 013): o período de teste e a conta desativada. Sempre o da ADMINISTRADORA (a própria, ou a
 * do cliente): calculado no banco (`sessao_usuario` → `conta`) a cada requisição, então liberar a conta vale na hora.
 *
 * - ativa: sem prazo (`acesso_ate` null) ou plano pago dentro do prazo;
 * - teste: plano 'teste' dentro do prazo (`diasRestantes`);
 * - expirada: prazo vencido. A conta fica DESATIVADA, não apagada: o login funciona, `me` e as preferências também
 *   (ações com `contaInativa: true`); todo o resto = 403 `conta_inativa`.
 */

/** Dias do teste do Pro (o mesmo `DIAS_TESTE_PRO` de src/config/planos.js; um teste confere). */
export const DIAS_TESTE = 14;

export const ESTADOS_CONTA = ['ativa', 'teste', 'expirada'];

/**
 * A `conta` que a `sessao_usuario` devolveu (ou nada, antes da 013) → `{ estado, plano, acessoAte, diasRestantes,
 * administradora, motivo }`. `motivo` só quando expirada: 'administradora_inativa' para usuários de cliente,
 * 'teste_encerrado' (plano 'teste') ou 'expirada' para os da Administradora.
 */
export function estadoDaConta(conta, papel) {
  const estado = ESTADOS_CONTA.includes(conta?.estado) ? conta.estado : 'ativa';
  const dias = Number(conta?.dias_restantes);
  let motivo = null;
  if (estado === 'expirada') {
    if (papel === 'filha') motivo = 'administradora_inativa';
    else motivo = conta?.plano === 'teste' ? 'teste_encerrado' : 'expirada';
  }
  return {
    estado,
    plano: conta?.plano ?? null,
    acessoAte: conta?.acesso_ate ?? null,
    diasRestantes: estado === 'teste' && Number.isFinite(dias) ? Math.max(0, dias) : null,
    administradora: conta?.administradora_nome ?? null,
    motivo,
  };
}

/**
 * 403 `conta_inativa` (com `motivo` e, para clientes, o nome da `administradora`) quando a conta está expirada e a ação
 * não está marcada com `contaInativa: true`.
 */
export function exigirContaAtiva(sessao, acao) {
  const conta = sessao?.conta;
  if (!conta || conta.estado !== 'expirada' || acao?.contaInativa === true) return;
  const dados = { motivo: conta.motivo };
  if (conta.motivo === 'administradora_inativa') dados.administradora = conta.administradora ?? '';
  throw new HttpError(
    403,
    `conta.inativa.${conta.motivo}`,
    'conta_inativa',
    { administradora: dados.administradora ?? '' },
    dados
  );
}
