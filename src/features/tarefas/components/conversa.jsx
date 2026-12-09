import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  Ban,
  CirclePlus,
  Loader2,
  Lock,
  LockOpen,
  RefreshCw,
  RotateCw,
  SendHorizontal,
  TriangleAlert,
  UserCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Textarea } from '@/components/ui/textarea';
import { useAuth } from '@/contexts/AuthContext';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { useConversa } from '../queries';
import { useEnviarMensagem, useMarcarLida } from '../mutations';
import { partesDoEvento } from '../dependencias';
import { PartesDaFrase } from './dependencias';
import { StatusBadge } from './status-badge';

const MAX_MENSAGEM = 4000;
/** O contador de caracteres só aparece perto do limite. */
const MOSTRAR_CONTADOR = 3500;
/** Distância do fim (px) que ainda conta como "no fim" para rolar sozinho. */
const PERTO_DO_FIM = 48;

/**
 * Rascunhos por chamado, em memória (sobrevivem a fechar e abrir o painel do mesmo chamado; não vão para o
 * localStorage). A chave inclui a empresa logada.
 */
const rascunhos = new Map();

const mesmoDia = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** "Hoje", "Ontem" ou a data por extenso no idioma ativo. */
function rotuloDoDia(data, locale, t) {
  const hoje = new Date();
  const ontem = new Date(hoje);
  ontem.setDate(hoje.getDate() - 1);
  if (mesmoDia(data, hoje)) return t('tarefas.conversa.hoje');
  if (mesmoDia(data, ontem)) return t('tarefas.conversa.ontem');
  return new Intl.DateTimeFormat(locale, { dateStyle: 'long' }).format(data);
}

function Hora({ iso, locale }) {
  const data = new Date(iso);
  if (Number.isNaN(data.getTime())) return null;
  return (
    <time
      dateTime={iso}
      title={new Intl.DateTimeFormat(locale, { dateStyle: 'full', timeStyle: 'short' }).format(data)}
      className="text-[11px] text-muted-foreground tabular-nums"
    >
      {new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(data)}
    </time>
  );
}

function SeparadorDia({ rotulo }) {
  return (
    <li role="separator" aria-label={rotulo} className="flex items-center gap-3 py-1">
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
      <span className="text-xs font-medium text-muted-foreground">{rotulo}</span>
      <span className="h-px flex-1 bg-border" aria-hidden="true" />
    </li>
  );
}

/**
 * Bolha de mensagem: as minhas à direita (primária suave), as do outro lado à esquerda (muted). Texto puro, sempre.
 * `autor` = a pessoa ("Você", o nome dela ou, sem nome, a empresa); `empresa` = a empresa, menor, ao lado do nome.
 */
function Bolha({ minha, autor, empresa, iso, texto, locale, rodape }) {
  return (
    <li className={cn('flex', minha ? 'justify-end' : 'justify-start')}>
      <div
        className={cn(
          'grid max-w-[85%] gap-1 rounded-2xl px-3 py-2 text-sm',
          minha ? 'rounded-br-sm bg-primary/10 text-foreground' : 'rounded-bl-sm bg-muted text-foreground'
        )}
      >
        <div className={cn('flex items-baseline gap-2', minha && 'justify-end')}>
          <span className="text-xs [overflow-wrap:anywhere]">
            <span className="font-semibold">{autor}</span>
            {empresa && <span className="text-muted-foreground"> · {empresa}</span>}
          </span>
          {iso && <Hora iso={iso} locale={locale} />}
        </div>
        <p className="m-0 break-words whitespace-pre-wrap">{texto}</p>
        {rodape}
      </div>
    </li>
  );
}

/** Mudança de status: linha compacta centralizada, com o comentário citado logo abaixo. */
function EventoStatus({ evento, autor, locale }) {
  const { t } = useI18n();
  return (
    <li className="grid justify-items-center gap-1.5 py-1 text-center">
      <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 text-xs text-muted-foreground">
        <RefreshCw className="size-3.5 shrink-0" aria-hidden="true" />
        {evento.automatico ? (
          <span>
            {t(
              evento.statusNovo === 'aguardando_cliente'
                ? 'tarefas.conversa.automaticoAguardando'
                : 'tarefas.conversa.automatico'
            )}
          </span>
        ) : evento.statusAnterior ? (
          <>
            <span>{t('tarefas.conversa.mudouStatus', { empresa: autor })}</span>
            <StatusBadge status={evento.statusAnterior} />
            <span>{t('tarefas.conversa.mudouStatusPara')}</span>
            <StatusBadge status={evento.statusNovo} />
          </>
        ) : (
          <>
            <span>{t('tarefas.conversa.definiuStatus', { empresa: autor })}</span>
            <StatusBadge status={evento.statusNovo} />
          </>
        )}
        <span aria-hidden="true">·</span>
        <Hora iso={evento.created_at} locale={locale} />
      </div>
      {evento.texto && (
        <blockquote className="m-0 max-w-[85%] rounded-md border-l-2 border-primary/50 bg-muted/60 px-3 py-2 text-left text-sm break-words whitespace-pre-wrap text-foreground">
          {evento.texto}
        </blockquote>
      )}
    </li>
  );
}

/** Responsável definido ou removido (015): linha centralizada como a de status. `responsavelNome` null = removeu. */
function EventoResponsavel({ evento, autor, locale }) {
  const { t } = useI18n();
  const removeu = evento.responsavelNome === null || evento.responsavelNome === undefined;
  return (
    <li className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 py-1 text-center text-xs text-muted-foreground">
      <UserCheck className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="[overflow-wrap:anywhere]">
        {removeu
          ? t('tarefas.responsavel.evento.removeu', { autor })
          : t('tarefas.responsavel.evento.definiu', {
              autor,
              nome: evento.responsavelNome || t('tarefas.responsavel.semNome'),
            })}
      </span>
      <span aria-hidden="true">·</span>
      <Hora iso={evento.created_at} locale={locale} />
    </li>
  );
}

/**
 * Evento de dependência (T1 fase 2: cancelada, religada, desbloqueada; 021: cancelada_cascata), com o link do chamado
 * referido.
 */
function EventoDependencia({ evento, locale }) {
  const { t } = useI18n();
  const Icone = evento.evento === 'desbloqueada' ? LockOpen : evento.evento === 'cancelada_cascata' ? Ban : Lock;
  return (
    <li className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-1 py-1 text-center text-xs text-muted-foreground">
      <Icone className="size-3.5 shrink-0" aria-hidden="true" />
      <span className="[overflow-wrap:anywhere]">
        <PartesDaFrase partes={partesDoEvento(evento, t)} />
      </span>
      <span aria-hidden="true">·</span>
      <Hora iso={evento.created_at} locale={locale} />
    </li>
  );
}

function ConversaSkeleton() {
  const { t } = useI18n();
  return (
    <div role="status" aria-live="polite" className="grid gap-3 p-4 sm:p-6">
      <span className="sr-only">{t('tarefas.conversa.carregando')}</span>
      <Skeleton className="mx-auto h-4 w-48" />
      <Skeleton className="h-14 w-3/5" />
      <Skeleton className="ml-auto h-10 w-1/2" />
      <Skeleton className="h-16 w-2/3" />
    </div>
  );
}

/**
 * Compositor fixo no rodapé: Textarea que cresce até ~6 linhas, contador perto do limite e botão Enviar.
 * Enter envia e Shift+Enter quebra a linha; no toque (sem teclado físico) Enter quebra a linha e só o botão envia.
 */
function Compositor({ chaveRascunho, onEnviar }) {
  const { t } = useI18n();
  const toque = useMediaQuery('(pointer: coarse)');
  const [texto, setTexto] = useState(() => rascunhos.get(chaveRascunho) ?? '');
  const id = `conversa-${chaveRascunho}`;

  const mudar = (valor) => {
    setTexto(valor);
    if (valor) rascunhos.set(chaveRascunho, valor);
    else rascunhos.delete(chaveRascunho);
  };

  const vazio = texto.trim() === '';
  const enviar = () => {
    if (vazio || texto.length > MAX_MENSAGEM) return;
    onEnviar(texto);
    mudar('');
  };

  return (
    <form
      className="grid gap-1.5 border-t bg-background p-3 sm:px-6"
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
      }}
    >
      <Label htmlFor={id} className="sr-only">
        {t('tarefas.conversa.escrever')}
      </Label>
      <div className="flex items-end gap-2">
        <Textarea
          id={id}
          value={texto}
          rows={1}
          maxLength={MAX_MENSAGEM}
          onChange={(e) => mudar(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !toque && !e.nativeEvent.isComposing) {
              e.preventDefault();
              enviar();
            }
          }}
          placeholder={t('tarefas.conversa.placeholder')}
          aria-describedby={`${id}-ajuda`}
          className="max-h-36 min-h-11 resize-none sm:min-h-10"
        />
        <Button
          type="submit"
          size="icon"
          className="size-11 shrink-0 sm:size-10"
          disabled={vazio}
          aria-label={t('tarefas.conversa.enviar')}
        >
          <SendHorizontal aria-hidden="true" />
        </Button>
      </div>
      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
        <span id={`${id}-ajuda`}>{t(toque ? 'tarefas.conversa.atalhoToque' : 'tarefas.conversa.atalho')}</span>
        {texto.length > MOSTRAR_CONTADOR && (
          <span className={cn('tabular-nums', texto.length >= MAX_MENSAGEM && 'font-medium text-destructive')}>
            {t('tarefas.conversa.contador', { n: texto.length, max: MAX_MENSAGEM })}
          </span>
        )}
      </div>
    </form>
  );
}

/**
 * Aba Conversa do chamado: linha do tempo (mensagens e mudanças de status) e o compositor. O autor aparece como a
 * pessoa (012: o nome gravado na hora, com a empresa ao lado; "Você" nas minhas) ou, nos eventos sem nome (antigos ou de
 * quem não tinha nome), a empresa. `ativa` = painel aberto e aba Conversa visível (polling de 15 s, marcar como lida).
 * `nomes` = { cliente, administradora, abertoPor? } (`abertoPor` = quem abriu o chamado, se o servidor souber).
 */
export function Conversa({ taskId, createdAt, naoLida, isPai, nomes, ativa }) {
  const { t, locale } = useI18n();
  const { uuid } = useAuth();
  const conversa = useConversa(taskId, { enabled: ativa });
  const { eventos } = conversa;
  const { mutateAsync: enviarMensagem } = useEnviarMensagem();
  const { mutate: marcarLida } = useMarcarLida();
  const [pendentes, setPendentes] = useState([]);
  const [novasAbaixo, setNovasAbaixo] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const rolagem = useRef(null);
  const noFim = useRef(true);
  const alturaAntes = useRef(null);
  const ultimoVisto = useRef(null);
  const marcado = useRef(null);

  const nomeDe = useCallback(
    (papel) =>
      papel === 'pai'
        ? nomes.administradora || t('app.papel.empresa.pai')
        : nomes.cliente || t('app.papel.empresa.filha'),
    [nomes, t]
  );
  /** `{ autor, empresa }` de um evento: "Você" (fui eu), o nome com a empresa, ou só a empresa. */
  const quemDe = useCallback(
    (e) => {
      const empresa = nomeDe(e.autorPapel);
      if (e.meuUsuario) return { autor: t('tarefas.conversa.voce'), empresa: null };
      if (e.autorNome) return { autor: e.autorNome, empresa };
      return { autor: empresa, empresa: null };
    },
    [nomeDe, t]
  );

  // Pendentes, rolagem e "visto até" são por chamado: quem renderiza usa key={taskId}.
  const irParaOFim = useCallback((suave = false) => {
    const el = rolagem.current;
    if (!el) return;
    el.scrollTo({ top: el.scrollHeight, behavior: suave ? 'smooth' : 'auto' });
    noFim.current = true;
    setNovasAbaixo(false);
  }, []);

  const aoRolar = () => {
    const el = rolagem.current;
    if (!el) return;
    noFim.current = el.scrollHeight - el.scrollTop - el.clientHeight < PERTO_DO_FIM;
    if (noFim.current) setNovasAbaixo(false);
  };

  // Eventos novos: rola para o fim se a pessoa já estava lá; senão, "Novas mensagens ↓". Anteriores carregados (no
  // topo): mantém a posição. Mensagem nova do outro lado vai para a região aria-live.
  const ultimo = eventos.at(-1);
  useLayoutEffect(() => {
    const el = rolagem.current;
    if (!el || !conversa.data) return;
    if (alturaAntes.current !== null) {
      el.scrollTop += el.scrollHeight - alturaAntes.current;
      alturaAntes.current = null;
      return;
    }
    const anterior = ultimoVisto.current;
    ultimoVisto.current = ultimo?.id ?? 0;
    if (anterior === null) {
      irParaOFim();
      return;
    }
    if (!ultimo || ultimo.id === anterior) return;
    if (noFim.current || ultimo.meu) irParaOFim(true);
    else setNovasAbaixo(true);
    if (!ultimo.meu && ultimo.tipo === 'mensagem') {
      setAnuncio(
        `${t('tarefas.conversa.anuncio', { empresa: ultimo.autorNome || nomeDe(ultimo.autorPapel) })}: ${ultimo.texto ?? ''}`
      );
    }
  }, [ultimo, conversa.data, irParaOFim, nomeDe, t]);

  // Pendentes novos (bolha "enviando") sempre levam ao fim.
  useLayoutEffect(() => {
    if (pendentes.some((p) => p.estado === 'enviando')) irParaOFim(true);
  }, [pendentes, irParaOFim]);

  // Lida: ao ficar visível com a conversa carregada, e de novo quando chega evento do outro lado.
  const ultimoDoOutro = useMemo(() => [...eventos].reverse().find((e) => !e.meu)?.id ?? 0, [eventos]);
  useEffect(() => {
    if (!ativa || !conversa.isSuccess) return;
    if (!ultimoDoOutro && !naoLida) return;
    const chave = `${taskId}:${ultimoDoOutro}`;
    if (marcado.current === chave) return;
    marcado.current = chave;
    marcarLida(taskId);
  }, [ativa, conversa.isSuccess, ultimoDoOutro, naoLida, taskId, marcarLida]);

  const mandar = async (chave, texto) => {
    setPendentes((lista) => [
      ...lista.filter((p) => p.chave !== chave),
      { chave, texto, estado: 'enviando', em: new Date().toISOString() },
    ]);
    try {
      await enviarMensagem({ taskId, texto });
      setPendentes((lista) => lista.filter((p) => p.chave !== chave));
    } catch (err) {
      setPendentes((lista) =>
        lista.map((p) => (p.chave === chave ? { ...p, estado: 'erro', erro: err?.message || '' } : p))
      );
    }
  };

  const carregarAnteriores = () => {
    alturaAntes.current = rolagem.current?.scrollHeight ?? null;
    conversa.fetchNextPage().catch(() => {
      alturaAntes.current = null;
    });
  };

  if (!conversa.data && conversa.isError) {
    return (
      <div role="alert" className="m-4 flex flex-col items-start gap-3 rounded-lg bg-destructive/10 p-4 text-sm sm:m-6">
        <p className="flex items-start gap-2 text-destructive">
          <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {conversa.error?.message || t('tarefas.conversa.erro')}
        </p>
        <Button variant="outline" className="h-11 sm:h-10" onClick={() => conversa.refetch()}>
          <RotateCw aria-hidden="true" />
          {t('app.tentarDeNovo')}
        </Button>
      </div>
    );
  }

  // Itens da linha do tempo com os separadores de dia.
  const itens = [];
  let diaAnterior = null;
  const comDia = (iso, chave) => {
    const data = new Date(iso);
    if (Number.isNaN(data.getTime())) return;
    if (!diaAnterior || !mesmoDia(diaAnterior, data)) {
      itens.push(<SeparadorDia key={`dia-${chave}`} rotulo={rotuloDoDia(data, locale, t)} />);
    }
    diaAnterior = data;
  };

  const inicioCarregado = conversa.data && !conversa.hasNextPage;
  if (inicioCarregado && createdAt) {
    comDia(createdAt, 'abertura');
    itens.push(
      <li
        key="abertura"
        className="flex flex-wrap items-center justify-center gap-1.5 py-1 text-xs text-muted-foreground"
      >
        <CirclePlus className="size-3.5" aria-hidden="true" />
        <span>
          {t('tarefas.conversa.aberto', {
            empresa: nomes.abertoPor ? `${nomes.abertoPor} · ${nomeDe('filha')}` : nomeDe('filha'),
          })}
        </span>
        <span aria-hidden="true">·</span>
        <Hora iso={createdAt} locale={locale} />
      </li>
    );
  }
  for (const e of eventos) {
    comDia(e.created_at, e.id);
    if (e.tipo === 'status') {
      itens.push(<EventoStatus key={e.id} evento={e} autor={quemDe(e).autor} locale={locale} />);
    } else if (e.tipo === 'responsavel') {
      itens.push(<EventoResponsavel key={e.id} evento={e} autor={quemDe(e).autor} locale={locale} />);
    } else if (e.tipo === 'dependencia') {
      itens.push(<EventoDependencia key={e.id} evento={e} locale={locale} />);
    } else {
      const quem = quemDe(e);
      itens.push(
        <Bolha
          key={e.id}
          minha={e.meu}
          autor={quem.autor}
          empresa={quem.empresa}
          iso={e.created_at}
          texto={e.texto}
          locale={locale}
        />
      );
    }
  }
  for (const p of pendentes) {
    comDia(p.em, p.chave);
    itens.push(
      <Bolha
        key={p.chave}
        minha
        autor={t('tarefas.conversa.voce')}
        texto={p.texto}
        locale={locale}
        rodape={
          p.estado === 'enviando' ? (
            <span
              className="inline-flex items-center justify-end gap-1 text-[11px] text-muted-foreground"
              role="status"
            >
              <Loader2 className="size-3 animate-spin" aria-hidden="true" />
              {t('tarefas.conversa.enviando')}
            </span>
          ) : (
            <span className="flex flex-wrap items-center justify-end gap-1.5 text-[11px] text-destructive" role="alert">
              <TriangleAlert className="size-3" aria-hidden="true" />
              {t('tarefas.conversa.naoEnviada')}
              {p.erro ? <span className="sr-only">{p.erro}</span> : null}
              <span aria-hidden="true">·</span>
              <button
                type="button"
                className="min-h-11 cursor-pointer font-medium underline underline-offset-2 sm:min-h-0"
                onClick={() => mandar(p.chave, p.texto)}
              >
                {t('tarefas.conversa.tentarDeNovo')}
              </button>
            </span>
          )
        }
      />
    );
  }

  const vazia = conversa.data && eventos.length === 0 && pendentes.length === 0;

  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={rolagem} onScroll={aoRolar} className="min-h-0 flex-1 overflow-y-auto p-4 sm:p-6">
        {!conversa.data ? (
          <ConversaSkeleton />
        ) : (
          <div className="grid gap-3">
            {conversa.hasNextPage && (
              <Button
                type="button"
                variant="outline"
                className="h-11 justify-self-center sm:h-9"
                onClick={carregarAnteriores}
                disabled={conversa.isFetchingNextPage}
              >
                {conversa.isFetchingNextPage && <Loader2 className="animate-spin" aria-hidden="true" />}
                {t('tarefas.conversa.carregarAnteriores')}
              </Button>
            )}
            <ul role="log" aria-label={t('tarefas.conversa.rotulo')} className="m-0 grid list-none gap-3 p-0">
              {itens}
            </ul>
            {vazia && (
              <p className="py-4 text-center text-sm text-muted-foreground">
                {t('tarefas.conversa.vazio', {
                  outro: isPai
                    ? nomes.cliente || t('tarefas.conversa.cliente')
                    : nomes.administradora || t('tarefas.conversa.administradora'),
                })}
              </p>
            )}
          </div>
        )}
      </div>

      {novasAbaixo && (
        <Button
          type="button"
          size="sm"
          className="absolute bottom-28 left-1/2 h-11 -translate-x-1/2 rounded-full shadow-md sm:h-9"
          onClick={() => irParaOFim(true)}
        >
          {t('tarefas.conversa.novas')}
          <ArrowDown aria-hidden="true" />
        </Button>
      )}

      <p className="sr-only" aria-live="polite">
        {anuncio}
      </p>

      <Compositor
        key={`${uuid}:${taskId}`}
        chaveRascunho={`${uuid}:${taskId}`}
        onEnviar={(texto) => mandar(`p-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, texto)}
      />
    </div>
  );
}
