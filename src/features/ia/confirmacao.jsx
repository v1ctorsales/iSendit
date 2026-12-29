import { useState } from 'react';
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
import { useI18n } from '@/i18n';

/** `pedido`: `{ tipo: 'recomecar' | 'trocarLocalidade' | 'sair', localidade?, destino? }` ou null. */
export function Confirmacao({ pedido, onFechar, onConfirmar }) {
  const { t } = useI18n();
  // O texto não some durante a animação de fechar.
  const [ultimo, setUltimo] = useState(pedido);
  if (pedido && pedido !== ultimo) setUltimo(pedido);
  const { tipo, localidade } = pedido ?? ultimo ?? { tipo: 'recomecar' };
  return (
    <AlertDialog open={Boolean(pedido)} onOpenChange={(open) => !open && onFechar()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="[overflow-wrap:anywhere]">
            {t(`ia.${tipo}.titulo`, { localidade })}
          </AlertDialogTitle>
          <AlertDialogDescription>{t(`ia.${tipo}.texto`)}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel className="h-11 sm:h-10">
            {t(tipo === 'sair' ? 'ia.sair.ficar' : 'app.cancelar')}
          </AlertDialogCancel>
          <AlertDialogAction className="h-11 sm:h-10" onClick={onConfirmar}>
            {t(`ia.${tipo}.confirmar`)}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
