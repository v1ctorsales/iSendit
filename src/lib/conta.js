// Estado da conta da Administradora (migration 013): período de teste e conta desativada. Vem do servidor (login,
// aceite do convite e account/me); o AuthContext guarda o do login até o `me` chegar.

/** Dias que, no fim do teste, a faixa vira aviso âmbar. */
export const DIAS_AVISO_TESTE = 3;

/**
 * `{ estado: 'ativa' | 'teste' | 'expirada', plano, acessoAte, diasRestantes, administradora, motivo }` ou null.
 * Usado no `me`, no login e no aceite do convite.
 */
export function normalizarConta(c) {
  if (!c || !['ativa', 'teste', 'expirada'].includes(c.estado)) return null;
  const dias = Number(c.diasRestantes);
  return {
    estado: c.estado,
    plano: c.plano ?? null,
    acessoAte: c.acessoAte ?? null,
    diasRestantes: Number.isFinite(dias) && c.diasRestantes !== null ? dias : null,
    administradora: c.administradora ?? null,
    motivo: c.motivo ?? null,
  };
}

const chavePrimeirosPassos = (usuarioId) => `isendit-primeiros-passos:${usuarioId}`;

/** Depois de confirmar um cadastro (o teste começou): o cartão de primeiros passos aparece nas Tarefas. */
export function marcarPrimeirosPassos(usuarioId) {
  try {
    if (usuarioId) localStorage.setItem(chavePrimeirosPassos(usuarioId), '1');
  } catch {
    // ignora
  }
}

export function mostrarPrimeirosPassos(usuarioId) {
  try {
    return Boolean(usuarioId) && localStorage.getItem(chavePrimeirosPassos(usuarioId)) === '1';
  } catch {
    return false;
  }
}

export function dispensarPrimeirosPassos(usuarioId) {
  try {
    localStorage.removeItem(chavePrimeirosPassos(usuarioId));
  } catch {
    // ignora
  }
}
