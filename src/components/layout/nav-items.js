import { Flame, Box, ListChecks, LockKeyhole, Settings, LifeBuoy } from 'lucide-react';

/** Itens da navegação (rótulo em `app.nav.itens.<chave>`). `roles` diz quem vê; sem `roles` = todos. */
export const NAV_ITEMS = [
  { to: '/firewall', chave: 'firewall', icon: Flame, roles: ['filha'] },
  { to: '/objetos', chave: 'objetos', icon: Box, roles: ['filha'] },
  { to: '/vpn', chave: 'vpn', icon: LockKeyhole, roles: ['filha'] },
  { to: '/tarefas', chave: 'tarefas', icon: ListChecks },
  { to: '/configuracoes', chave: 'configuracoes', icon: Settings },
  { to: '/ajuda', chave: 'ajuda', icon: LifeBuoy },
];

export function navItemsFor(role) {
  return NAV_ITEMS.filter((item) => !item.roles || item.roles.includes(role));
}

// Papel: `app.papel.<role>` (curto), `app.papel.empresa.<role>` e `app.papel.descricao.<role>`.
