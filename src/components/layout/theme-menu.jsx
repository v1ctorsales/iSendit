import { Monitor, Moon, Sun } from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const OPTIONS = [
  { value: 'light', label: 'Claro', icon: Sun },
  { value: 'dark', label: 'Escuro', icon: Moon },
  { value: 'system', label: 'Sistema', icon: Monitor },
];

/**
 * Seletor de tema (claro/escuro/sistema).
 * As classes vêm da sidebar, que decide em que tamanhos o item mostra só o ícone:
 * `labelClass` esconde o texto, `iconOnlyClass` centraliza o ícone, `tooltipClass` controla o tooltip.
 */
export function ThemeMenu({ labelClass, iconOnlyClass, tooltipClass = 'hidden' }) {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const current = OPTIONS.find((o) => o.value === theme) ?? OPTIONS[2];
  const Icon = resolvedTheme === 'dark' ? Moon : Sun;

  const trigger = (
    <DropdownMenuTrigger asChild>
      <Button
        variant="ghost"
        className={cn(
          'h-10 w-full justify-start gap-3 px-3 text-sidebar-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
          iconOnlyClass
        )}
        aria-label={`Tema: ${current.label}`}
      >
        <Icon className="size-5" aria-hidden="true" />
        <span className={cn('truncate', labelClass)}>Tema: {current.label}</span>
      </Button>
    </DropdownMenuTrigger>
  );

  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>{trigger}</TooltipTrigger>
        <TooltipContent side="right" className={tooltipClass}>
          Tema: {current.label}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent side="right" align="end" className="w-44">
        <DropdownMenuLabel>Tema</DropdownMenuLabel>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={theme} onValueChange={setTheme}>
          {OPTIONS.map(({ value, label, icon: OptIcon }) => (
            <DropdownMenuRadioItem key={value} value={value}>
              <OptIcon className="size-4" aria-hidden="true" />
              {label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
