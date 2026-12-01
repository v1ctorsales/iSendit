import { CircleCheck, CircleDot, CircleHelp, CircleX, Box, Flame, RefreshCw } from 'lucide-react';

/**
 * Status gravados em tasks.status. As cores vêm dos tokens --status-* (globals.css).
 * `badge`: classes do StatusBadge; `dot`: bolinha dos filtros.
 */
export const STATUS = {
  aberto: {
    value: 'aberto',
    label: 'Aberto',
    plural: 'Abertas',
    icon: CircleDot,
    badge: 'bg-status-aberto/15 text-[color-mix(in_oklab,var(--status-aberto)_65%,var(--foreground))] ring-status-aberto/40',
    dot: 'bg-status-aberto',
  },
  em_andamento: {
    value: 'em_andamento',
    label: 'Em andamento',
    plural: 'Em andamento',
    icon: RefreshCw,
    badge: 'bg-status-em-andamento/20 text-[color-mix(in_oklab,var(--status-em-andamento)_40%,var(--foreground))] ring-status-em-andamento/50',
    dot: 'bg-status-em-andamento',
  },
  concluido: {
    value: 'concluido',
    label: 'Concluído',
    plural: 'Concluídas',
    icon: CircleCheck,
    badge: 'bg-status-concluido/15 text-[color-mix(in_oklab,var(--status-concluido)_50%,var(--foreground))] ring-status-concluido/40',
    dot: 'bg-status-concluido',
  },
  cancelado: {
    value: 'cancelado',
    label: 'Cancelado',
    plural: 'Canceladas',
    icon: CircleX,
    badge: 'bg-status-cancelado/15 text-[color-mix(in_oklab,var(--status-cancelado)_75%,var(--foreground))] ring-status-cancelado/40',
    dot: 'bg-status-cancelado',
  },
};

export const STATUS_DESCONHECIDO = {
  value: 'desconhecido',
  label: 'Desconhecido',
  plural: 'Desconhecido',
  icon: CircleHelp,
  badge: 'bg-status-desconhecido/15 text-muted-foreground ring-status-desconhecido/40',
  dot: 'bg-status-desconhecido',
};

/** Ordem de exibição (filtros e Select de status). */
export const STATUS_ORDEM = ['aberto', 'em_andamento', 'concluido', 'cancelado'];

export function getStatus(value) {
  return STATUS[String(value ?? '').toLowerCase()] ?? STATUS_DESCONHECIDO;
}

const COR_REGRA = 'text-[#d9480f] dark:text-[#ff8a50]';
const COR_OBJETO = 'text-[#1c7ed6] dark:text-[#5cb8ff]';

/** Tipos gravados em tasks.type. */
export const TIPOS = {
  regrafw: { value: 'regrafw', label: 'Regra de firewall', icon: Flame, cor: COR_REGRA },
  ip: { value: 'ip', label: 'Objeto IP', icon: Box, cor: COR_OBJETO },
  fqdn: { value: 'fqdn', label: 'Objeto FQDN', icon: Box, cor: COR_OBJETO },
  addressGroup: { value: 'addressGroup', label: 'Objeto Grupo', icon: Box, cor: COR_OBJETO },
};

export function getTipo(value) {
  return TIPOS[value] ?? { value, label: value || 'Desconhecido', icon: Box, cor: 'text-muted-foreground' };
}

/** Quantas tarefas a API devolve (limit 10 em getTasks/getTasksDestinataria). */
export const LIMITE_TAREFAS = 10;
