import { Link } from 'react-router-dom';
import { ShieldCheck, Terminal, Workflow } from 'lucide-react';
import { Logo } from '@/components/brand/logo';
import { SeletorIdioma } from '@/components/seletor-idioma';
import { SITE } from '@/config/site';
import { adicionarTextos, useI18n } from '@/i18n';
import { TEXTOS_AUTH } from '@/i18n/dicionarios/pt-BR/paginas';

// Login e Reset importam este layout: os textos de acesso (auth.*) chegam com eles.
adicionarTextos('pt-BR', TEXTOS_AUTH);

const ICONES_DESTAQUES = [Workflow, Terminal, ShieldCheck];

/**
 * Layout das telas públicas de acesso (login, redefinição de senha).
 * Desktop: painel da marca à esquerda + conteúdo à direita. Celular: uma coluna com o logo no topo.
 * O seletor de idioma fica discreto no canto superior direito.
 * `painel`: conteúdo do painel da marca no lugar da frase e dos destaques (o /cadastro mostra o que vem no teste).
 */
export function AuthLayout({ children, painel }) {
  const { t } = useI18n();
  const paginaInicial = t('comum.site.paginaInicial', { nome: SITE.nome });
  return (
    <div className="relative grid min-h-svh bg-background text-foreground lg:grid-cols-2">
      <SeletorIdioma className="absolute top-3 right-3 z-10 sm:top-4 sm:right-4" />
      {/* Painel da marca (desktop) */}
      <aside className="relative hidden overflow-hidden bg-gradient-to-br from-[#f5e1ff] via-[#ead0fa] to-[#d9b3f2] p-10 lg:flex lg:flex-col lg:justify-between dark:from-[#2a1a36] dark:via-[#24162f] dark:to-[#141118]">
        <Link to="/" className="self-start rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <Logo title={paginaInicial} className="h-10 text-[#2a1236] dark:text-[#f2eef6]" />
        </Link>
        {painel ?? (
          <div className="max-w-md space-y-6">
            <p className="text-3xl leading-tight font-semibold text-[#4a1d63] dark:text-[#ecdcf7]">
              {t('auth.layout.frase')}
            </p>
            <ul className="space-y-4">
              {t('auth.layout.destaques').map((text, i) => {
                const Icon = ICONES_DESTAQUES[i];
                return (
                  <li key={text} className="flex items-start gap-3 text-sm text-[#4a1d63]/90 dark:text-[#ecdcf7]/85">
                    <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-md bg-white/70 text-primary-hover dark:bg-white/10 dark:text-primary">
                      <Icon className="size-4" aria-hidden="true" />
                    </span>
                    <span className="pt-1.5">{text}</span>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
        <p className="text-xs text-[#4a1d63]/70 dark:text-[#ecdcf7]/60">{t('auth.layout.rodape')}</p>
      </aside>

      {/* Conteúdo */}
      <main className="flex flex-col items-center justify-center px-4 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <Link
            to="/"
            className="mx-auto mb-8 flex w-fit rounded-md outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 lg:hidden"
          >
            <Logo title={paginaInicial} className="h-10 text-foreground" />
          </Link>
          {children}
        </div>
      </main>
    </div>
  );
}
