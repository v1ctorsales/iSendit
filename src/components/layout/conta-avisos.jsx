import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Clock, KeyRound, LogOut, MapPin, MessageCircle, UserPlus, Users, X } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { Button, buttonVariants } from '@/components/ui/button';
import { useI18n } from '@/i18n';
import { DIAS_AVISO_TESTE, dispensarPrimeirosPassos, mostrarPrimeirosPassos } from '@/lib/conta';
import { cn } from '@/lib/utils';

/*
 * Avisos da conta (migration 013) dentro do AppShell: a faixa do período de teste, a tela de conta inativa e o cartão de
 * primeiros passos depois do cadastro pelo site.
 */

const CONTATO_ASSINAR = '/contato?interesse=assinar';
const CHAVE_FAIXA = 'isendit-faixa-teste';

/** Marca da sessão atual (o token): dispensar a faixa vale até o próximo login. */
function marcaDaSessao() {
  try {
    return (localStorage.getItem('authToken') || '').slice(-24);
  } catch {
    return '';
  }
}

function faixaDispensada() {
  try {
    return sessionStorage.getItem(CHAVE_FAIXA) === marcaDaSessao();
  } catch {
    return false;
  }
}

/**
 * "Teste do Pro: faltam N dias." no topo do conteúdo, para os usuários da Administradora em teste. Nos últimos 3 dias,
 * em âmbar. Dispensável até o próximo login.
 */
export function FaixaTeste({ conta }) {
  const { t } = useI18n();
  const [dispensada, setDispensada] = useState(faixaDispensada);
  if (dispensada || conta?.estado !== 'teste') return null;
  const dias = conta.diasRestantes ?? 0;
  const urgente = dias <= DIAS_AVISO_TESTE;
  const dispensar = () => {
    try {
      sessionStorage.setItem(CHAVE_FAIXA, marcaDaSessao());
    } catch {
      // ignora
    }
    setDispensada(true);
  };
  return (
    <div
      role="status"
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-1 border-b px-4 py-2 text-sm sm:px-6 lg:px-8',
        urgente
          ? 'border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-700/60 dark:bg-amber-950/40 dark:text-amber-100'
          : 'border-primary/20 bg-primary/5 text-foreground'
      )}
    >
      <Clock className="size-4 shrink-0" aria-hidden="true" />
      <span className="font-medium">
        {dias === 1 ? t('app.conta.faixa.falta1') : t('app.conta.faixa.faltam', { n: dias })}
      </span>
      <Link
        to={CONTATO_ASSINAR}
        className="rounded-sm font-medium underline underline-offset-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50"
      >
        {t('app.conta.faixa.falar')}
      </Link>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        onClick={dispensar}
        className="ml-auto size-8 text-current hover:bg-black/5 dark:hover:bg-white/10"
        aria-label={t('app.conta.faixa.dispensar')}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}

/**
 * A conta da Administradora expirou: no lugar de todas as telas. Os dados ficam guardados; só Preferências e Sair
 * continuam (o menu lateral muda junto).
 */
export function ContaInativa({ conta }) {
  const { t } = useI18n();
  const { role, logout } = useAuth();
  const i = (chave, vars) => t(`app.conta.inativa.${chave}`, vars);
  const cliente = role === 'filha';
  const titulo = cliente ? i('tituloCliente') : conta?.motivo === 'expirada' ? i('tituloExpirada') : i('tituloTeste');
  return (
    <div className="mx-auto flex w-full max-w-xl flex-1 flex-col justify-center px-4 py-10 sm:px-6">
      <section aria-labelledby="conta-inativa-titulo" className="rounded-xl border bg-card p-6 shadow-sm sm:p-8">
        <span className="mb-4 flex size-11 items-center justify-center rounded-full bg-primary/10 text-primary">
          <KeyRound className="size-5" aria-hidden="true" />
        </span>
        <h1 id="conta-inativa-titulo" className="text-xl font-semibold tracking-tight sm:text-2xl">
          {titulo}
        </h1>
        <p className="mt-3 text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {cliente
            ? i('textoCliente', { administradora: conta?.administradora || i('suaAdministradora') })
            : i('texto')}
        </p>
        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          {!cliente && (
            <Link to={CONTATO_ASSINAR} className={cn(buttonVariants(), 'h-10')}>
              <MessageCircle aria-hidden="true" />
              {i('falar')}
            </Link>
          )}
          <Button type="button" variant="outline" className="h-10" onClick={logout}>
            <LogOut aria-hidden="true" />
            {i('sair')}
          </Button>
        </div>
      </section>
    </div>
  );
}

const PASSOS = [
  { chave: 'cliente', to: '/configuracoes?aba=clientes&novo=1', icon: UserPlus },
  { chave: 'localidade', to: '/configuracoes?aba=clientes', icon: MapPin },
  { chave: 'equipe', to: '/configuracoes?aba=usuarios', icon: Users },
];

/** Cartão de primeiros passos nas Tarefas, depois de confirmar o cadastro. Dispensável (por usuário, neste navegador). */
export function PrimeirosPassos() {
  const { t } = useI18n();
  const { usuario } = useAuth();
  const [visivel, setVisivel] = useState(() => mostrarPrimeirosPassos(usuario?.id));
  if (!visivel) return null;
  const p = (chave) => t(`app.conta.primeirosPassos.${chave}`);
  const dispensar = () => {
    dispensarPrimeirosPassos(usuario?.id);
    setVisivel(false);
  };
  return (
    <div className="mx-auto w-full max-w-7xl px-4 pt-6 sm:px-6 lg:px-8">
      <section
        aria-labelledby="primeiros-passos-titulo"
        className="relative rounded-xl border border-primary/20 bg-primary/5 p-5 sm:p-6"
      >
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={dispensar}
          className="absolute top-2 right-2 size-8"
          aria-label={p('dispensar')}
        >
          <X aria-hidden="true" />
        </Button>
        <h2 id="primeiros-passos-titulo" className="pr-8 text-lg font-semibold">
          {p('titulo')}
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">{p('texto')}</p>
        <ol className="mt-4 grid gap-3 md:grid-cols-3">
          {PASSOS.map(({ chave, to, icon: Icon }, n) => (
            <li key={chave}>
              <Link
                to={to}
                className="group flex h-full items-start gap-3 rounded-lg border bg-card p-4 outline-none transition-colors hover:border-primary/40 focus-visible:ring-[3px] focus-visible:ring-ring/50"
              >
                <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground">
                  {n + 1}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1.5 text-sm font-medium">
                    <Icon className="size-4 shrink-0 text-primary" aria-hidden="true" />
                    {p(chave)}
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">{p(`${chave}Texto`)}</span>
                </span>
                <ArrowRight
                  className="mt-1 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </Link>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
