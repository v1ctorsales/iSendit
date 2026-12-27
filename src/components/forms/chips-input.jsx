import { useMemo, useRef, useState } from 'react';
import { Command as CommandPrimitive } from 'cmdk';
import { Boxes, Loader2, Plus, X } from 'lucide-react';
import { useI18n } from '@/i18n';
import { Badge } from '@/components/ui/badge';
import { CommandEmpty, CommandGroup, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { mergeTokens, resolvedorDeNomes, splitTokens } from './chips';
import { PendenteBadge } from './pendente-badge';
import { VipBadge } from './vip-badge';

const MAX_SUGGESTIONS = 50;
const CREATE_VALUE = '__isendit_criar__';
const identity = (x) => x;

/**
 * Multi-seleção em chips com sugestões (Popover + Command).
 *
 * - value / onChange: lista de strings (nomes).
 * - inputValue / onInputValueChange: texto ainda não transformado em chip. Controlado pelo pai
 *   para que o submit também aproveite o que ficou digitado (ver `finalTokens`).
 * - suggestions: [{ nome, info, grupo?, vip?, pendente? }]; `info` aparece como texto secundário; `grupo` mostra o selo
 *   "Grupo"; `vip` (023), o selo "VIP" na sugestão e no chip;
 *   `pendente` (T1 fase 3) mostra o selo "Pendente – chamado #N" na sugestão e no chip selecionado.
 * - filter(suggestion): esconde sugestões (ex.: objetos com `set macaddr` no destino).
 * - transform(token): aplicado a cada chip novo (ex.: maiúsculas nas portas).
 * - allowFreeText: false = só aceita nomes que existem em `suggestions` (T0: o que entra é o nome do inventário; digitar
 *   em outra caixa resolve para o nome exato quando só há um). O que não existe fica no campo, com o aviso.
 * - notFound(texto): conteúdo da lista quando a pesquisa não acha nada (campos restritos; ex.: link para Enviar objeto).
 *
 * Teclado: Enter, vírgula ou Tab criam chip; colar "a, b, c" cria três; Backspace com o campo
 * vazio remove o último; setas navegam nas sugestões; Esc fecha a lista.
 */
export function ChipsInput({
  id,
  label,
  value,
  onChange,
  inputValue,
  onInputValueChange,
  suggestions = [],
  filter,
  transform = identity,
  allowFreeText = true,
  loading = false,
  placeholder,
  emptyText: emptyTextProp,
  notFound,
  dicaPendente,
  invalid = false,
  disabled = false,
  'aria-describedby': describedBy,
}) {
  const { t } = useI18n();
  const emptyText = emptyTextProp ?? t('formularios.chips.nenhumaSugestao');
  const [localText, setLocalText] = useState('');
  const text = inputValue ?? localText;
  const setText = onInputValueChange ?? setLocalText;
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState('');
  const anchorRef = useRef(null);
  const inputRef = useRef(null);

  const options = useMemo(() => {
    const seen = new Set();
    return suggestions.filter((s) => {
      if (!s?.nome || seen.has(s.nome)) return false;
      seen.add(s.nome);
      return filter ? filter(s) : true;
    });
  }, [suggestions, filter]);

  const resolve = useMemo(
    () => (allowFreeText ? undefined : resolvedorDeNomes(options.map((o) => o.nome))),
    [allowFreeText, options]
  );

  const selected = useMemo(() => new Set(value), [value]);
  // Selos do chip selecionado: VIP (023) e o chamado pendente (T1 fase 3).
  const comSelo = useMemo(
    () => new Map(suggestions.filter((s) => s?.pendente || s?.vip).map((s) => [s.nome, s])),
    [suggestions]
  );
  const query = text.trim().toLowerCase();
  const matches = useMemo(() => {
    const list = options.filter(
      (o) =>
        !selected.has(o.nome) &&
        (!query || o.nome.toLowerCase().includes(query) || (o.info || '').toLowerCase().includes(query))
    );
    return { total: list.length, shown: list.slice(0, MAX_SUGGESTIONS) };
  }, [options, selected, query]);

  const pendingTokens = splitTokens(text).map(transform);
  const showCreate =
    allowFreeText &&
    pendingTokens.length > 0 &&
    !(
      pendingTokens.length === 1 &&
      (selected.has(pendingTokens[0]) || matches.shown.some((o) => o.nome === pendingTokens[0]))
    );

  const commit = (raw) => {
    const { value: next, rejected } = mergeTokens(value, raw, { transform, resolve });
    if (next.length !== value.length) onChange(next);
    // Campo restrito: o que não existe fica no campo para a pessoa corrigir (nada some sem aviso).
    setText(rejected.join(', '));
    setNotice(rejected.length ? t('formularios.chips.naoEncontrado', { itens: rejected.join(', ') }) : '');
  };

  const addOne = (nome) => {
    if (!selected.has(nome)) onChange([...value, nome]);
    setText('');
    setNotice('');
    inputRef.current?.focus();
  };

  const remove = (chip) => {
    onChange(value.filter((v) => v !== chip));
    inputRef.current?.focus();
  };

  const hasItems = !loading && (showCreate || matches.shown.length > 0);

  const handleKeyDown = (e) => {
    if (e.key === 'Enter') {
      // Com a lista aberta e itens visíveis, o Command escolhe o item destacado.
      if (open && hasItems) return;
      e.preventDefault();
      if (text.trim()) commit(text);
    } else if (e.key === ',' || e.key === ';') {
      e.preventDefault();
      if (text.trim()) commit(text);
    } else if (e.key === 'Backspace' && !text && value.length) {
      e.preventDefault();
      onChange(value.slice(0, -1));
    } else if (e.key === 'ArrowDown' && !open) {
      setOpen(true);
    } else if (e.key === 'Escape' && open) {
      e.preventDefault();
      setOpen(false);
    }
  };

  const handlePaste = (e) => {
    const pasted = e.clipboardData?.getData('text') ?? '';
    if (!/[,;\n]/.test(pasted)) return;
    e.preventDefault();
    commit(`${text},${pasted}`);
  };

  // Tab não prende o foco: ao sair do campo (Tab ou clique fora) o texto pendente vira chip (no campo restrito, só o
  // que existe; o resto fica no campo com o aviso).
  const handleBlur = () => {
    setOpen(false);
    if (text.trim()) commit(text);
  };

  return (
    <div className="space-y-1">
      <Popover open={open && !disabled} onOpenChange={setOpen}>
        <CommandPrimitive label={label} shouldFilter={false} loop vimBindings={false} className="relative w-full">
          <PopoverAnchor asChild>
            <div
              ref={anchorRef}
              onClick={() => inputRef.current?.focus()}
              className={cn(
                'flex min-h-10 w-full min-w-0 cursor-text flex-wrap items-center gap-1.5 rounded-md border border-input bg-transparent px-2 py-1.5 shadow-xs transition-[color,box-shadow] dark:bg-input/30',
                'focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50',
                invalid && 'border-destructive ring-destructive/20 dark:ring-destructive/40',
                disabled && 'pointer-events-none opacity-50'
              )}
            >
              {value.map((chip) => (
                <Badge
                  key={chip}
                  variant="secondary"
                  className="max-w-full flex-wrap justify-start gap-1 py-1 pr-1 pl-2 text-xs"
                >
                  <span className="max-w-full truncate" title={chip}>
                    {chip}
                  </span>
                  {comSelo.get(chip)?.vip && <VipBadge className="h-5 px-1.5 text-[11px]" />}
                  <PendenteBadge
                    pendente={comSelo.get(chip)?.pendente}
                    dica={dicaPendente}
                    className="h-5 px-1.5 text-[11px]"
                  />
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      remove(chip);
                    }}
                    className="pointer-events-auto rounded-sm p-0.5 text-muted-foreground outline-none hover:bg-foreground/10 hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50"
                    aria-label={t('formularios.chips.remover', { item: chip })}
                  >
                    <X className="size-3" aria-hidden="true" />
                  </button>
                </Badge>
              ))}
              <CommandPrimitive.Input
                ref={inputRef}
                data-chips-input={id}
                value={text}
                onValueChange={(v) => {
                  setText(v);
                  setOpen(true);
                }}
                onFocus={() => setOpen(true)}
                onBlur={handleBlur}
                onKeyDown={handleKeyDown}
                onPaste={handlePaste}
                placeholder={value.length ? undefined : placeholder}
                disabled={disabled}
                aria-invalid={invalid || undefined}
                aria-describedby={describedBy}
                className="h-7 min-w-[8rem] flex-1 bg-transparent text-base outline-none placeholder:text-muted-foreground md:text-sm"
              />
            </div>
          </PopoverAnchor>

          <PopoverContent
            align="start"
            className="w-(--radix-popover-trigger-width) min-w-[12rem] p-0"
            onOpenAutoFocus={(e) => e.preventDefault()}
            onCloseAutoFocus={(e) => e.preventDefault()}
            onInteractOutside={(e) => {
              if (anchorRef.current?.contains(e.target)) e.preventDefault();
            }}
            // Mantém o foco no campo ao clicar num item.
            onMouseDown={(e) => e.preventDefault()}
          >
            <CommandList>
              {loading ? (
                <div className="flex items-center gap-2 px-3 py-4 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" /> {t('app.carregando')}
                </div>
              ) : (
                <>
                  {!hasItems && (
                    <CommandEmpty className="px-3 py-4 text-sm text-muted-foreground">
                      {allowFreeText
                        ? t('formularios.chips.digiteEnter')
                        : query && notFound
                          ? notFound(text.trim())
                          : emptyText}
                    </CommandEmpty>
                  )}
                  {showCreate && (
                    <CommandGroup>
                      <CommandItem value={CREATE_VALUE} onSelect={() => commit(text)}>
                        <Plus aria-hidden="true" />
                        <span className="truncate">
                          {pendingTokens.length > 1
                            ? t('formularios.chips.adicionarVarios', { n: pendingTokens.length })
                            : t('formularios.chips.adicionarUm', { item: pendingTokens[0] })}
                        </span>
                      </CommandItem>
                    </CommandGroup>
                  )}
                  {matches.shown.length > 0 && (
                    <CommandGroup heading={allowFreeText ? t('formularios.chips.sugestoes') : undefined}>
                      {matches.shown.map((o) => (
                        <CommandItem key={o.nome} value={o.nome} onSelect={() => addOne(o.nome)}>
                          <div className="flex min-w-0 flex-1 flex-col">
                            <span className="truncate">{o.nome}</span>
                            {o.info && <span className="truncate text-xs text-muted-foreground">{o.info}</span>}
                          </div>
                          <PendenteBadge pendente={o.pendente} dica={dicaPendente} estatico className="shrink-0" />
                          {o.vip && <VipBadge className="shrink-0" />}
                          {o.grupo && (
                            <Badge variant="outline" className="shrink-0 font-normal text-muted-foreground">
                              <Boxes aria-hidden="true" />
                              {t('formularios.chips.grupo')}
                            </Badge>
                          )}
                        </CommandItem>
                      ))}
                      {matches.total > matches.shown.length && (
                        <p className="px-2 py-1.5 text-xs text-muted-foreground">
                          {t('formularios.chips.mostrando', {
                            exibidos: matches.shown.length,
                            total: matches.total,
                          })}
                        </p>
                      )}
                    </CommandGroup>
                  )}
                </>
              )}
            </CommandList>
          </PopoverContent>
        </CommandPrimitive>
      </Popover>
      <p aria-live="polite" className={cn('text-xs text-destructive', !notice && 'sr-only')}>
        {notice}
      </p>
    </div>
  );
}
