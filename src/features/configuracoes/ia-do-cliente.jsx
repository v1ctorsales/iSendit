import { useId, useState } from 'react';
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
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { useDefinirIaDoCliente } from '@/features/clientes/mutations';
import { useMe } from '@/features/conta/queries';
import { useI18n } from '@/i18n';

/**
 * Pedir com IA (025) no painel do cliente: um interruptor que grava na hora. Ligar pede confirmação (diz para onde o texto
 * vai); desligar, não. Sem provedor configurado não dá para ligar, mas quem já estava ligado pode ser desligado.
 */
export function IaDoCliente({ cliente }) {
  const { t, formatarData } = useI18n();
  const c = (chave, vars) => t(`configuracoes.clientes.ia.${chave}`, vars);
  const base = useId();
  const [confirmando, setConfirmando] = useState(false);
  const { data: me } = useMe();
  const { mutate: definir, isPending } = useDefinirIaDoCliente();
  const ligada = cliente.iaAtiva === true;
  const disponivel = me?.ia?.disponivel === true;

  return (
    <section aria-labelledby={`${base}-titulo`} className="rounded-lg border p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="grid gap-1">
          <h3 id={`${base}-titulo`} className="text-sm font-semibold">
            <Label htmlFor={`${base}-ligar`}>{c('titulo')}</Label>
          </h3>
          <div id={`${base}-ajuda`} className="grid gap-1 text-sm text-muted-foreground">
            <p>{c('texto')}</p>
            {me && !disponivel && <p className="font-medium">{c('indisponivel')}</p>}
            {ligada && cliente.iaAtivadaEm && (
              <p className="text-xs">
                {c('ligadaEm', { data: formatarData(cliente.iaAtivadaEm, { dateStyle: 'short', timeStyle: 'short' }) })}
              </p>
            )}
          </div>
        </div>
        {/* Área de toque de 44px no celular em volta do Switch. */}
        <span className="flex h-11 shrink-0 items-center sm:h-auto sm:pt-0.5">
          <Switch
            id={`${base}-ligar`}
            checked={ligada}
            disabled={isPending || (!disponivel && !ligada)}
            onCheckedChange={(v) => (v ? setConfirmando(true) : definir({ uuid: cliente.uuid, ativa: false }))}
            aria-describedby={`${base}-ajuda`}
          />
        </span>
      </div>

      <AlertDialog open={confirmando} onOpenChange={setConfirmando}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="[overflow-wrap:anywhere]">
              {c('confirmarTitulo', { nome: cliente.nome || cliente.email })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {c('confirmarAntes')} <strong className="text-foreground">{me?.ia?.provedor}</strong>
              {c('confirmarDepois')}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 sm:h-10">{t('app.cancelar')}</AlertDialogCancel>
            <AlertDialogAction className="h-11 sm:h-10" onClick={() => definir({ uuid: cliente.uuid, ativa: true })}>
              {c('ligar')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
