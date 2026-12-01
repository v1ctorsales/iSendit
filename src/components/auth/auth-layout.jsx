import { ShieldCheck, Terminal, Workflow } from 'lucide-react';
import logo from '@/img/isendit.webp';

const DESTAQUES = [
  { icon: Workflow, text: 'Chamados de regras e objetos entre o cliente e quem administra o firewall' },
  { icon: Terminal, text: 'Script FortiOS pronto para colar, gerado a partir do pedido' },
  { icon: ShieldCheck, text: 'Interfaces e objetos importados direto do config do FortiGate' },
];

/**
 * Layout das telas públicas de acesso (login, redefinição de senha).
 * Desktop: painel da marca à esquerda + conteúdo à direita. Celular: uma coluna com o logo no topo.
 */
export function AuthLayout({ children }) {
  return (
    <div className="grid min-h-svh bg-background text-foreground lg:grid-cols-2">
      {/* Painel da marca (desktop) */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-[#f5e1ff] via-[#ead0fa] to-[#d9b3f2] p-10 lg:flex lg:flex-col lg:justify-between dark:from-[#2a1a36] dark:via-[#24162f] dark:to-[#141118]">
        <img src={logo} alt="iSendIt" className="h-12 w-auto self-start rounded-lg bg-white/80 px-3 py-2 dark:bg-white/90" />
        <div className="max-w-md space-y-6">
          <p className="text-3xl leading-tight font-semibold text-[#4a1d63] dark:text-[#ecdcf7]">
            Do pedido ao script de firewall, sem ruído.
          </p>
          <ul className="space-y-4">
            {DESTAQUES.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-start gap-3 text-sm text-[#4a1d63]/90 dark:text-[#ecdcf7]/85">
                <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-white/70 text-primary-hover dark:bg-white/10 dark:text-primary">
                  <Icon className="size-4" aria-hidden="true" />
                </span>
                <span className="pt-1.5">{text}</span>
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-[#4a1d63]/70 dark:text-[#ecdcf7]/60">iSendIt · chamados de segurança da informação</p>
      </aside>

      {/* Conteúdo */}
      <main className="flex flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <img src={logo} alt="iSendIt" className="mx-auto mb-8 h-12 w-auto lg:hidden dark:rounded-lg dark:bg-white/90 dark:px-3 dark:py-2" />
          {children}
        </div>
      </main>
    </div>
  );
}
