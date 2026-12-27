import { useState } from 'react';
import {
  History,
  KeyRound,
  LifeBuoy,
  ListRestart,
  Loader2,
  LogIn,
  LogOut,
  MonitorSmartphone,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react';
import { toast } from 'sonner';
import { FormSection, InlineError } from '@/components/forms/form-layout';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useEncerrarOutrasSessoes } from '@/features/conta/mutations';
import { useAtividadeSeguranca } from '@/features/conta/queries';
import { tempoRelativo } from '@/features/usuarios/regras';
import { useI18n } from '@/i18n';
import { MfaSecao } from './mfa-secao';
import { TrocarSenhaDialog } from './trocar-senha-dialog';

function useS() {
  const { t } = useI18n();
  return (chave, vars) => t(`configuracoes.seguranca.${chave}`, vars);
}

function Senha() {
  const s = useS();
  const [trocando, setTrocando] = useState(false);
  return (
    <>
      <p className="text-sm text-muted-foreground">{s('senhaTexto')}</p>
      <Button
        type="button"
        variant="outline"
        className="h-11 justify-self-start sm:h-10"
        onClick={() => setTrocando(true)}
      >
        <KeyRound aria-hidden="true" />
        {s('trocarSenha')}
      </Button>
      <TrocarSenhaDialog open={trocando} onOpenChange={setTrocando} />
    </>
  );
}

function Sessoes() {
  const { t } = useI18n();
  const s = useS();
  const [confirmando, setConfirmando] = useState(false);
  const { mutate: encerrar, isPending } = useEncerrarOutrasSessoes();

  const confirmar = (event) => {
    // O diálogo só fecha quando o servidor responder.
    event.preventDefault();
    encerrar(undefined, {
      onSuccess: (data) => toast.success(data?.message || s('sessoesEncerradas')),
      onError: (error) => toast.error(error.message || t('app.erros.encerrarSessoes')),
      onSettled: () => setConfirmando(false),
    });
  };

  return (
    <>
      <p className="text-sm text-muted-foreground">{s('sessoesTexto')}</p>
      <Button
        type="button"
        variant="outline"
        className="h-11 justify-self-start sm:h-10"
        onClick={() => setConfirmando(true)}
      >
        <LogOut aria-hidden="true" />
        {s('sairDosOutros')}
      </Button>
      <AlertDialog open={confirmando} onOpenChange={(aberto) => !isPending && setConfirmando(aberto)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{s('sairTitulo')}</AlertDialogTitle>
            <AlertDialogDescription>{s('sairTexto')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 sm:h-10" disabled={isPending}>
              {t('app.cancelar')}
            </AlertDialogCancel>
            <AlertDialogAction className="h-11 sm:h-10" onClick={confirmar} disabled={isPending}>
              {isPending && <Loader2 className="animate-spin" aria-hidden="true" />}
              {s('sairDosOutros')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

const ICONES = {
  login: LogIn,
  senha_alterada: KeyRound,
  senha_redefinida: KeyRound,
  sessoes_encerradas: LogOut,
  mfa_ativada: ShieldCheck,
  mfa_desativada: ShieldOff,
  mfa_desativada_admin: ShieldOff,
  mfa_codigos_novos: ListRestart,
  mfa_codigo_recuperacao: LifeBuoy,
  mfa_bloqueio: ShieldAlert,
};

/** 'BR' → "Brasil" / "Brazil" no idioma da tela; código que o navegador não conhece fica como veio. */
function nomeDoPais(pais, locale) {
  if (!pais) return null;
  try {
    return new Intl.DisplayNames([locale], { type: 'region' }).of(pais) ?? pais;
  } catch {
    return pais;
  }
}

function Evento({ evento }) {
  const { locale, formatarData } = useI18n();
  const s = useS();
  const Icone = ICONES[evento.tipo] ?? ShieldCheck;
  const detalhes = [evento.navegador, nomeDoPais(evento.pais, locale)].filter(Boolean).join(' · ');
  return (
    <li className="flex items-start gap-3 py-3 first:pt-0 last:pb-0">
      <span className="flex size-9 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
        <Icone className="size-4" aria-hidden="true" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium">{s(`tipos.${evento.tipo}`)}</p>
        <p className="text-sm text-muted-foreground [overflow-wrap:anywhere]">
          {detalhes && `${detalhes} · `}
          <time dateTime={evento.em} title={formatarData(evento.em, { dateStyle: 'full', timeStyle: 'short' })}>
            {tempoRelativo(evento.em, locale)}
          </time>
        </p>
      </div>
    </li>
  );
}

function Atividade() {
  const s = useS();
  const { data, error, refetch } = useAtividadeSeguranca();

  let conteudo;
  if (data?.length) {
    conteudo = (
      <ul className="divide-y">
        {data.map((e) => (
          <Evento key={e.id} evento={e} />
        ))}
      </ul>
    );
  } else if (data) {
    conteudo = <p className="text-sm text-muted-foreground">{s('atividadeVazia')}</p>;
  } else if (error) {
    conteudo = <InlineError message={error.message} onRetry={() => refetch()} />;
  } else {
    conteudo = (
      <div className="grid gap-4" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-3">
            <Skeleton className="size-9 rounded-full" />
            <div className="grid flex-1 gap-1.5">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-3 w-56 max-w-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <>
      {conteudo}
      <p className="text-xs text-muted-foreground">{s('atividadeRodape')}</p>
    </>
  );
}

/** Aba Segurança (022), da própria pessoa: verificação em duas etapas, senha, sessões e atividade recente. Aparece também com a conta inativa. */
export function SegurancaTab() {
  const s = useS();
  return (
    <div className="grid gap-4">
      <MfaSecao />
      <FormSection icon={KeyRound} title={s('senha')}>
        <Senha />
      </FormSection>
      <FormSection icon={MonitorSmartphone} title={s('sessoes')}>
        <Sessoes />
      </FormSection>
      <FormSection icon={History} title={s('atividade')}>
        <Atividade />
      </FormSection>
    </div>
  );
}
