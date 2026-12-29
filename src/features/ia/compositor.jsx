import { SendHorizontal, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { ID_MENSAGEM, MAX_MENSAGEM } from './conversa-estado';

const MOSTRAR_CONTADOR = 800;

/** Primeira tela: a frase e os exemplos, que preenchem o campo sem enviar. */
export function Inicio({ disabled, onExemplo }) {
  const { t } = useI18n();
  return (
    <div className="grid gap-3">
      <p className="flex items-start gap-2 text-sm">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
        {t('ia.inicio.frase')}
      </p>
      <div role="group" aria-label={t('ia.inicio.exemplosTitulo')} className="grid gap-2">
        {t('ia.inicio.exemplos').map((exemplo) => (
          <Button
            key={exemplo}
            type="button"
            variant="outline"
            disabled={disabled}
            onClick={() => onExemplo(exemplo)}
            className="h-auto min-h-11 justify-start whitespace-normal py-2 text-left font-normal"
          >
            {exemplo}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** O campo da mensagem. `motivo`: por que não dá para enviar agora. */
export function Compositor({ texto, onTexto, onEnviar, toque, motivo, bloqueado, podeEnviar }) {
  const { t } = useI18n();
  return (
    <form
      className="shrink-0 border-t bg-background p-3 sm:px-6"
      onSubmit={(e) => {
        e.preventDefault();
        onEnviar();
      }}
    >
      <div className="mx-auto grid w-full max-w-3xl gap-1.5">
        <Label htmlFor={ID_MENSAGEM} className="sr-only">
          {t('ia.mensagem')}
        </Label>
        <div className="flex items-end gap-2">
          <Textarea
            id={ID_MENSAGEM}
            value={texto}
            rows={2}
            maxLength={MAX_MENSAGEM}
            disabled={bloqueado}
            onChange={(e) => onTexto(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && !toque && !e.nativeEvent.isComposing) {
                e.preventDefault();
                onEnviar();
              }
            }}
            placeholder={motivo ?? t('ia.placeholder')}
            aria-describedby={`${ID_MENSAGEM}-ajuda`}
            className="max-h-36 min-h-11 resize-none"
          />
          <Button
            type="submit"
            size="icon"
            className="size-11 shrink-0"
            disabled={!podeEnviar || !texto.trim()}
            aria-label={t('ia.enviar')}
          >
            <SendHorizontal aria-hidden="true" />
          </Button>
        </div>
        <div className="flex items-start justify-between gap-2 text-xs text-muted-foreground">
          <p id={`${ID_MENSAGEM}-ajuda`}>
            {motivo && <span className="font-medium text-foreground">{motivo} </span>}
            {t('ia.aviso')}
          </p>
          {texto.length > MOSTRAR_CONTADOR && (
            <span
              className={cn('shrink-0 tabular-nums', texto.length >= MAX_MENSAGEM && 'font-medium text-destructive')}
            >
              {texto.length}/{MAX_MENSAGEM}
            </span>
          )}
        </div>
      </div>
    </form>
  );
}
