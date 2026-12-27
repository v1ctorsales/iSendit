import { ArrowRightLeft } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';

/** Selo "VIP" (023): VIP ou grupo de VIP no Destino, na lista de sugestões e no chip. */
export function VipBadge({ className }) {
  return (
    <Badge
      variant="outline"
      className={cn(
        'border-violet-500/40 bg-violet-500/10 font-normal text-violet-800 dark:text-violet-300',
        className
      )}
    >
      <ArrowRightLeft aria-hidden="true" />
      VIP
    </Badge>
  );
}
