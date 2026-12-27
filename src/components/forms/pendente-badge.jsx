import { useState } from 'react';
import { Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

const ESTILO = 'border-amber-500/40 bg-amber-500/10 font-normal text-amber-800 dark:text-amber-300';

/**
 * Selo "Pendente – chamado #N" (T1 fase 3): objeto pedido pelo iSendIt cujo chamado ainda não foi concluído
 * (`pendente` de `objetos.list`). Usá-lo numa regra ou num grupo deixa o chamado novo bloqueado até o #N ser concluído.
 *
 * - estatico: dentro de outro elemento interativo (item da lista de sugestões): só o selo, com a dica no `title` e para
 *   leitor de tela. Sem ele (chip selecionado): botão com tooltip (mouse, foco e toque).
 * - dica: outra explicação, fora dos formulários (seção Interfaces da localidade).
 */
export function PendenteBadge({ pendente, dica: dicaPropria, estatico = false, className }) {
  const { t } = useI18n();
  const [aberto, setAberto] = useState(false);
  if (!pendente) return null;
  const rotulo = pendente.numero
    ? t('formularios.pendente.selo', { numero: pendente.numero })
    : t('formularios.pendente.seloSemNumero');
  const dica = dicaPropria ?? t('formularios.pendente.dica');

  if (estatico) {
    return (
      <Badge variant="outline" className={cn(ESTILO, className)} title={dica}>
        <Clock aria-hidden="true" />
        {rotulo}
        <span className="sr-only">. {dica}</span>
      </Badge>
    );
  }

  return (
    <Tooltip open={aberto} onOpenChange={setAberto}>
      <TooltipTrigger asChild>
        <Badge asChild variant="outline" className={cn('cursor-help', ESTILO, className)}>
          <button
            type="button"
            aria-label={`${rotulo}. ${dica}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setAberto((v) => !v);
            }}
          >
            <Clock aria-hidden="true" />
            {rotulo}
          </button>
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs break-words">{dica}</TooltipContent>
    </Tooltip>
  );
}
