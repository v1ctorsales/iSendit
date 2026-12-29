import { Sparkles } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { useI18n } from '@/i18n';

/** Selo "Criada com IA" (025): o chamado nasceu no Pedir com IA. Os dois lados veem, só no detalhe. */
export function SeloIa({ task }) {
  const { t } = useI18n();
  if (task.criadaComIa !== true) return null;
  return (
    <Badge
      variant="outline"
      className="shrink-0 gap-1 border-primary/30 px-1.5 py-0 text-[11px] font-normal text-muted-foreground"
      title={t('tarefas.lista.criadaComIaAjuda')}
    >
      <Sparkles className="size-3 text-primary" aria-hidden="true" />
      {t('tarefas.lista.criadaComIa')}
    </Badge>
  );
}
