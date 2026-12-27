import { Ban, Copy, Link2, Lock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { dependenciasPendentes, linkDoChamado, partesDaCascata, partesDaDependencia } from '../dependencias';
import { StatusBadge, TipoIcon } from './status-badge';

/**
 * T1 fase 2: o que a tela mostra de um chamado bloqueado por dependência (o servidor nunca manda o script dele).
 * As frases vêm de `../dependencias.js` (testadas); aqui só o desenho: `#N` vira link para o chamado, o objeto em negrito.
 */

/** Partes de uma frase (`{ texto } | { link, texto } | { negrito }`). */
export function PartesDaFrase({ partes }) {
  const { t } = useI18n();
  return partes.map((p, i) => {
    if (p.link != null) {
      return (
        <Link
          key={i}
          to={linkDoChamado(p.link)}
          className="font-mono font-semibold text-primary underline underline-offset-2 hover:no-underline"
          aria-label={t('tarefas.dependencias.abrir', { chamado: p.texto })}
        >
          {p.texto}
        </Link>
      );
    }
    if (p.negrito !== undefined) {
      return (
        <strong key={i} className="font-semibold break-all">
          {p.negrito}
        </strong>
      );
    }
    return <span key={i}>{p.texto}</span>;
  });
}

/**
 * 021: no diálogo de cancelar (Administradora e Admin do cliente), quem será cancelado junto: "Os chamados #11 e #12
 * dependem deste objeto e também serão cancelados.". Nada se a cascata está vazia (chamados de regra, por exemplo).
 */
export function AvisoDeCascata({ cascata, id, tipo }) {
  const { t, locale } = useI18n();
  const partes = partesDaCascata(cascata, t, locale, tipo);
  if (!partes.length) return null;
  return (
    <p
      id={id}
      className="flex items-start gap-2 rounded-lg border border-destructive/50 bg-destructive/10 p-3 text-sm font-medium leading-relaxed text-destructive"
    >
      <Ban className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span>
        <PartesDaFrase partes={partes} />
      </span>
    </p>
  );
}

/**
 * Aviso no topo do detalhe (para todos que veem o chamado): uma linha por dependência ainda não concluída. Nada se o
 * chamado não está bloqueado.
 */
export function AvisoDeDependencias({ task }) {
  const { t } = useI18n();
  const pendentes = dependenciasPendentes(task?.dependencias);
  if (!pendentes.length) return null;
  return (
    <section
      aria-labelledby="aviso-dependencias"
      className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-950 dark:text-amber-100"
    >
      <h3 id="aviso-dependencias" className="mb-1.5 flex items-center gap-2 font-semibold">
        <Lock className="size-4 shrink-0" aria-hidden="true" />
        {t('tarefas.dependencias.titulo')}
      </h3>
      <ul className="m-0 grid list-none gap-1.5 p-0">
        {pendentes.map((dep) => (
          <li key={dep.id} className="leading-relaxed">
            <PartesDaFrase partes={partesDaDependencia(dep, task.type, t)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * No lugar do script (Administradora e Admin do cliente): o bloco escuro sem o texto, o motivo e o Copiar
 * desabilitado (o motivo também no tooltip e no aria-describedby).
 */
export function ScriptBloqueado() {
  const { t } = useI18n();
  const motivoId = 'script-bloqueado-motivo';
  return (
    <div className="relative overflow-hidden rounded-lg bg-[#282A36] p-4 pt-12 ring-1 ring-black/20">
      <Tooltip>
        <TooltipTrigger asChild>
          {/* O botão desabilitado não recebe foco nem hover: o span segura o tooltip. */}
          <span tabIndex={0} className="absolute top-2 right-2 z-10 rounded-md outline-none focus-visible:ring-2">
            <Button
              type="button"
              size="sm"
              disabled
              aria-describedby={motivoId}
              className="pointer-events-none h-8 bg-white/10 text-[#F8F8F2]"
            >
              <Copy aria-hidden="true" />
              {t('tarefas.script.copiar')}
            </Button>
          </span>
        </TooltipTrigger>
        <TooltipContent>{t('tarefas.dependencias.copiarBloqueado')}</TooltipContent>
      </Tooltip>
      <p className="m-0 flex items-start gap-2 text-sm text-[#F8F8F2]">
        <Lock className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        <span id={motivoId}>
          {t('tarefas.dependencias.scriptBloqueado')}{' '}
          <span className="sr-only">{t('tarefas.dependencias.copiarBloqueado')}</span>
        </span>
      </p>
    </div>
  );
}

/** Lista de chamados ligados (Dependências ou Dependentes), cada um com o status (o mesmo StatusBadge). */
export function ListaDeChamados({ id, titulo, ajuda, itens }) {
  const { t } = useI18n();
  if (!itens?.length) return null;
  return (
    <section aria-labelledby={id} className="space-y-2">
      <h3 id={id} className="flex items-center gap-2 text-sm font-semibold">
        <Link2 className="size-4 text-muted-foreground" aria-hidden="true" />
        {titulo}
      </h3>
      {ajuda && <p className="text-xs text-muted-foreground">{ajuda}</p>}
      <ul className="m-0 grid list-none gap-1.5 p-0">
        {itens.map((c) => {
          const numero = c.numero ? `#${c.numero}` : `(${t('tarefas.dependencias.semNumero')})`;
          return (
            <li
              key={c.id}
              className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-md border bg-card px-3 py-2 text-sm"
            >
              <TipoIcon type={c.type} />
              <Link to={linkDoChamado(c.id)} className={cn('min-w-0 flex-1 truncate hover:underline')}>
                <span className="font-mono tabular-nums text-muted-foreground">{numero}</span>{' '}
                <span className="font-medium">{c.nome || t('app.semNome')}</span>
              </Link>
              <StatusBadge status={c.status} />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
