import { useState } from 'react';
import { Layers, LockKeyhole, Waypoints } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/i18n';
import { detalheDaInterface } from '@/lib/interfaces';
import { cn } from '@/lib/utils';

const ESTILO = {
  zona: {
    Icone: Layers,
    className: 'border-border bg-secondary text-secondary-foreground',
  },
  sdwan: {
    Icone: Waypoints,
    className: 'border-primary/30 bg-primary/10 text-primary',
  },
  vpn: {
    Icone: LockKeyhole,
    className: 'border-teal-500/40 bg-teal-500/10 text-teal-800 dark:text-teal-300',
  },
};

/**
 * Selo de zona (`config system zone`), de zona SD-WAN (T0) ou de túnel de VPN (024) ao lado do nome da interface.
 * Interface comum: nada.
 * Passar o mouse, focar ou tocar mostra os membros ("Zona SD-WAN: wan1, wan2"). Usado na seção Interfaces da localidade
 * e (fase 2) no seletor de interface do formulário de regra.
 */
export function InterfaceBadge({ tipo, membros = [], estatico = false, className }) {
  const { t } = useI18n();
  const [aberto, setAberto] = useState(false);
  const estilo = ESTILO[tipo];
  if (!estilo) return null;
  const { Icone } = estilo;
  const rotulo = t(`formularios.interfaceBadge.${tipo}`);
  const detalhe = detalheDaInterface(t, tipo, membros);

  // Dentro de outro elemento interativo (item do seletor, botão do Combobox): só o selo, sem botão nem tooltip.
  // Os membros vão no texto secundário da opção (visível com mouse, teclado e toque).
  if (estatico) {
    return (
      <Badge variant="outline" className={cn('font-normal', estilo.className, className)}>
        <Icone aria-hidden="true" />
        {rotulo}
      </Badge>
    );
  }

  return (
    <Tooltip open={aberto} onOpenChange={setAberto}>
      <TooltipTrigger asChild>
        <Badge asChild variant="outline" className={cn('cursor-help font-normal', estilo.className, className)}>
          {/* Botão: foco pelo teclado e toque abrem a lista de membros (o tooltip do Radix não abre no toque). */}
          <button
            type="button"
            aria-label={`${rotulo}. ${detalhe}`}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setAberto((v) => !v);
            }}
          >
            <Icone aria-hidden="true" />
            {rotulo}
          </button>
        </Badge>
      </TooltipTrigger>
      <TooltipContent className="max-w-xs break-words">{detalhe}</TooltipContent>
    </Tooltip>
  );
}
