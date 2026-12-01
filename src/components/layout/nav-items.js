import { Flame, Box, ListChecks, Settings, LifeBuoy } from 'lucide-react';

/** Itens da navegação. `roles` diz quem vê; sem `roles` = todos. */
export const NAV_ITEMS = [
  { to: '/firewall', label: 'Enviar regra', icon: Flame, roles: ['filha'] },
  { to: '/objetos', label: 'Enviar objeto', icon: Box, roles: ['filha'] },
  { to: '/tarefas', label: 'Tarefas', icon: ListChecks },
  { to: '/configuracoes', label: 'Configurações', icon: Settings },
  { to: '/ajuda', label: 'Ajuda', icon: LifeBuoy },
];

export function navItemsFor(role) {
  return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(role));
}

export const ROLE_LABEL = { pai: 'Pai', filha: 'Filha' };
export const ROLE_DESCRIPTION = {
  pai: 'Recebe e executa as tarefas',
  filha: 'Envia regras e objetos',
};
