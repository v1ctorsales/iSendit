/** Regras dos clientes que as telas compartilham (mesmos limites do servidor: nome 1..100, e-mail 254). */
export const MAX_NOME_CLIENTE = 100;
export const MAX_EMAIL = 254;

// Conferência leve no front; quem decide é o zod do servidor (a mensagem dele vai para o campo).
export const emailValido = (email) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());

/** Status do cliente (account/listClientes). */
export const STATUS_CLIENTE = ['ativo', 'pendente', 'expirado', 'nao_enviado'];

/** Filtros da lista (?status=): sem parâmetro = todos. `sem_convite` junta expirado e não enviado. */
export const FILTROS_STATUS = {
  ativos: (c) => c.status === 'ativo',
  pendente: (c) => c.status === 'pendente',
  sem_convite: (c) => c.status === 'expirado' || c.status === 'nao_enviado',
};
