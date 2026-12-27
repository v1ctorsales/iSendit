import {
  ArrowRightLeft,
  Box,
  Cable,
  CircleCheck,
  CircleDot,
  CircleHelp,
  CircleX,
  Flame,
  Hourglass,
  LockKeyhole,
  RefreshCw,
} from 'lucide-react';

/**
 * Status gravados em tasks.status. As cores vêm dos tokens --status-* (globals.css).
 * `badge`: classes do StatusBadge; `dot`: bolinha dos filtros. `chave`/`chavePlural`: rótulos no dicionário
 * (`t(s.chave)`); o valor gravado nunca muda com o idioma.
 */
export const STATUS = {
  aberto: {
    value: 'aberto',
    chave: 'tarefas.status.aberto',
    chavePlural: 'tarefas.statusPlural.aberto',
    icon: CircleDot,
    badge:
      'bg-status-aberto/15 text-[color-mix(in_oklab,var(--status-aberto)_65%,var(--foreground))] ring-status-aberto/40',
    dot: 'bg-status-aberto',
  },
  em_andamento: {
    value: 'em_andamento',
    chave: 'tarefas.status.em_andamento',
    chavePlural: 'tarefas.statusPlural.em_andamento',
    icon: RefreshCw,
    badge:
      'bg-status-em-andamento/20 text-[color-mix(in_oklab,var(--status-em-andamento)_40%,var(--foreground))] ring-status-em-andamento/50',
    dot: 'bg-status-em-andamento',
  },
  aguardando_cliente: {
    value: 'aguardando_cliente',
    chave: 'tarefas.status.aguardando_cliente',
    chavePlural: 'tarefas.statusPlural.aguardando_cliente',
    icon: Hourglass,
    badge:
      'bg-status-aguardando/15 text-[color-mix(in_oklab,var(--status-aguardando)_70%,var(--foreground))] ring-status-aguardando/40',
    dot: 'bg-status-aguardando',
  },
  concluido: {
    value: 'concluido',
    chave: 'tarefas.status.concluido',
    chavePlural: 'tarefas.statusPlural.concluido',
    icon: CircleCheck,
    badge:
      'bg-status-concluido/15 text-[color-mix(in_oklab,var(--status-concluido)_50%,var(--foreground))] ring-status-concluido/40',
    dot: 'bg-status-concluido',
  },
  cancelado: {
    value: 'cancelado',
    chave: 'tarefas.status.cancelado',
    chavePlural: 'tarefas.statusPlural.cancelado',
    icon: CircleX,
    badge:
      'bg-status-cancelado/15 text-[color-mix(in_oklab,var(--status-cancelado)_75%,var(--foreground))] ring-status-cancelado/40',
    dot: 'bg-status-cancelado',
  },
};

export const STATUS_DESCONHECIDO = {
  value: 'desconhecido',
  chave: 'tarefas.status.desconhecido',
  chavePlural: 'tarefas.statusPlural.desconhecido',
  icon: CircleHelp,
  badge: 'bg-status-desconhecido/15 text-muted-foreground ring-status-desconhecido/40',
  dot: 'bg-status-desconhecido',
};

/** Ordem de exibição (filtros e Select de status). */
export const STATUS_ORDEM = ['aberto', 'em_andamento', 'aguardando_cliente', 'concluido', 'cancelado'];

export function getStatus(value) {
  return STATUS[String(value ?? '').toLowerCase()] ?? STATUS_DESCONHECIDO;
}

const COR_REGRA = 'text-[#d9480f] dark:text-[#ff8a50]';
const COR_OBJETO = 'text-[#1c7ed6] dark:text-[#5cb8ff]';
const COR_SERVICO = 'text-[#0c8599] dark:text-[#3bc9db]';
const COR_NAT = 'text-[#6741d9] dark:text-[#b197fc]';
const COR_VPN = 'text-[#087f5b] dark:text-[#38d9a9]';

/** Tipos gravados em tasks.type (T0 fase 3: `mac`, `servico` e `grupoServico`; 023: `vip` e `ippool`; 024: `vpn`). */
export const TIPOS = {
  regrafw: { value: 'regrafw', chave: 'tarefas.tipos.regrafw', icon: Flame, cor: COR_REGRA },
  ip: { value: 'ip', chave: 'tarefas.tipos.ip', icon: Box, cor: COR_OBJETO },
  fqdn: { value: 'fqdn', chave: 'tarefas.tipos.fqdn', icon: Box, cor: COR_OBJETO },
  mac: { value: 'mac', chave: 'tarefas.tipos.mac', icon: Box, cor: COR_OBJETO },
  addressGroup: { value: 'addressGroup', chave: 'tarefas.tipos.addressGroup', icon: Box, cor: COR_OBJETO },
  servico: { value: 'servico', chave: 'tarefas.tipos.servico', icon: Cable, cor: COR_SERVICO },
  grupoServico: { value: 'grupoServico', chave: 'tarefas.tipos.grupoServico', icon: Cable, cor: COR_SERVICO },
  vip: { value: 'vip', chave: 'tarefas.tipos.vip', icon: ArrowRightLeft, cor: COR_NAT },
  ippool: { value: 'ippool', chave: 'tarefas.tipos.ippool', icon: ArrowRightLeft, cor: COR_NAT },
  vpn: { value: 'vpn', chave: 'tarefas.tipos.vpn', icon: LockKeyhole, cor: COR_VPN },
};

/** Tipo desconhecido: mostra o valor gravado como está (ou "Desconhecido"). */
export function getTipo(value) {
  return (
    TIPOS[value] ?? {
      value,
      chave: 'tarefas.tipos.desconhecido',
      bruto: value || null,
      icon: Box,
      cor: 'text-muted-foreground',
    }
  );
}

/** Rótulo do tipo no idioma ativo. */
export const rotuloTipo = (t, tipo) => tipo.bruto ?? t(tipo.chave);
