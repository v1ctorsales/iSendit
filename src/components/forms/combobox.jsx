import { useState } from 'react';
import { Check, ChevronsUpDown, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

/**
 * Seleção única com busca (Popover + Command).
 * options: [{ value, label, description?, badge? }]. `value` é o que vai para o estado; `label` é exibido; `badge`
 * (nó React, sem elemento interativo) aparece ao lado do label, na lista e no botão.
 * `onHighlight(value)`: opção destacada pelo mouse ou pelas setas (ex.: prefetch dos dados dela).
 */
export function Combobox({
  id,
  value,
  onChange,
  options,
  placeholder: placeholderProp,
  searchPlaceholder: searchPlaceholderProp,
  emptyText: emptyTextProp,
  loading = false,
  disabled = false,
  invalid = false,
  'aria-describedby': describedBy,
  onHighlight,
  className,
}) {
  const { t } = useI18n();
  const placeholder = placeholderProp ?? t('formularios.seletores.selecione');
  const searchPlaceholder = searchPlaceholderProp ?? t('formularios.seletores.buscar');
  const emptyText = emptyTextProp ?? t('formularios.seletores.nada');
  const [open, setOpen] = useState(false);
  const current = options.find((o) => o.value === value);
  // O cmdk só avisa a opção destacada quando o valor dele é controlado. O valor do cmdk vem sem os
  // espaços das pontas, então a opção é achada de volta pelo valor aparado.
  const [destacada, setDestacada] = useState('');
  const highlightProps = onHighlight
    ? {
        value: destacada,
        onValueChange: (v) => {
          setDestacada(v);
          const opcao = options.find((o) => o.value === v || o.value.trim() === v);
          if (opcao) onHighlight(opcao.value);
        },
      }
    : {};

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          id={id}
          type="button"
          variant="outline"
          role="combobox"
          aria-expanded={open}
          aria-invalid={invalid || undefined}
          aria-describedby={describedBy}
          disabled={disabled || loading}
          className={cn(
            'h-10 w-full min-w-0 justify-between px-3 font-normal',
            !current && 'text-muted-foreground',
            className
          )}
        >
          <span className="flex min-w-0 items-baseline gap-2">
            {loading ? (
              <span className="flex items-center gap-2">
                <Loader2 className="size-4 animate-spin" aria-hidden="true" /> Carregando…
              </span>
            ) : current ? (
              <>
                <span className={cn('truncate', current.description && 'max-w-[60%] shrink-0')}>{current.label}</span>
                {current.badge && (
                  <span className={cn('flex min-w-0 items-center gap-1', current.description && 'shrink-0')}>
                    {current.badge}
                  </span>
                )}
                {current.description && (
                  <span className="truncate text-xs text-muted-foreground">{current.description}</span>
                )}
              </>
            ) : (
              <span className="truncate">{placeholder}</span>
            )}
          </span>
          <ChevronsUpDown className="size-4 opacity-50" aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-(--radix-popover-trigger-width) min-w-[12rem] p-0">
        <Command
          {...highlightProps}
          filter={(itemValue, search, keywords) => {
            const haystack = [itemValue, ...(keywords || [])].join(' ').toLowerCase();
            return haystack.includes(search.trim().toLowerCase()) ? 1 : 0;
          }}
        >
          <CommandInput placeholder={searchPlaceholder} className="h-10" />
          <CommandList>
            <CommandEmpty>{emptyText}</CommandEmpty>
            <CommandGroup>
              {options.map((o) => (
                <CommandItem
                  key={o.value}
                  value={o.value}
                  keywords={[o.label, o.description].filter(Boolean)}
                  onSelect={() => {
                    onChange(o.value);
                    setOpen(false);
                  }}
                >
                  <Check className={cn('size-4', o.value === value ? 'opacity-100' : 'opacity-0')} aria-hidden="true" />
                  <div className="flex min-w-0 flex-col">
                    <span className="flex min-w-0 items-center gap-2">
                      <span className="truncate">{o.label}</span>
                      {o.badge}
                    </span>
                    {o.description && <span className="truncate text-xs text-muted-foreground">{o.description}</span>}
                  </div>
                </CommandItem>
              ))}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
}
