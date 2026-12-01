import { useEffect, useId, useRef, useState } from 'react';
import { Check, Loader2, Pencil, Plus, Trash2, X } from 'lucide-react';
import { toast } from 'sonner';
import { InlineError } from '@/components/forms/form-layout';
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
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';

const sameName = (a, b) => a.trim().toLocaleLowerCase('pt-BR') === b.trim().toLocaleLowerCase('pt-BR');

function IconButton({ label, className, ...props }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={label}
          className={cn('size-10', className)}
          {...props}
        />
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Campo "Adicionar" do topo. Enter adiciona. */
function AddRow({ id, label, placeholder, items, disabled, onAdd }) {
  const [value, setValue] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const submit = async (event) => {
    event.preventDefault();
    const nome = value.trim();
    if (!nome) {
      setError('Informe um nome.');
      return;
    }
    if (items.some((item) => sameName(item, nome))) {
      setError('Já existe um item com esse nome.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onAdd(nome);
      setValue('');
    } catch (err) {
      setError(err.message || 'Não foi possível adicionar.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={submit} className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <Input
          id={id}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError('');
          }}
          placeholder={placeholder}
          disabled={disabled || saving}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${id}-erro` : undefined}
          autoComplete="off"
          className="h-10 min-w-0 flex-1"
        />
        <Button type="submit" disabled={disabled || saving} className="h-10">
          {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Plus aria-hidden="true" />}
          <span className="max-sm:sr-only">Adicionar</span>
        </Button>
      </div>
      {error && (
        <p id={`${id}-erro`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      )}
    </form>
  );
}

/** Linha em edição: input inline + Salvar/Cancelar. Montada a cada edição, então começa com o nome atual. */
function EditRow({ item, items, onStopEdit, onRename }) {
  const inputId = useId();
  const [value, setValue] = useState(item);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    // Foca e seleciona o nome depois do render (o Tooltip do botão Editar ainda está fechando).
    const frame = requestAnimationFrame(() => inputRef.current?.select());
    return () => cancelAnimationFrame(frame);
  }, []);

  // Enquanto salva, o campo fica readOnly (não disabled) para o foco continuar nele: Esc e o erro do 409 seguem acessíveis.
  const save = async () => {
    if (saving) return;
    const novo = value.trim();
    if (!novo) {
      setError('Informe um nome.');
      return;
    }
    if (novo === item) {
      onStopEdit();
      return;
    }
    if (items.some((other) => other !== item && sameName(other, novo))) {
      setError('Já existe um item com esse nome.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onRename(item, novo);
      onStopEdit();
    } catch (err) {
      // 409 (duplicado) e demais erros: mantém o nome antigo na lista e mostra o erro no campo.
      setError(err.message || 'Não foi possível salvar.');
      inputRef.current?.focus();
    } finally {
      setSaving(false);
    }
  };

  const onKeyDown = (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      save();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      onStopEdit();
    }
  };

  return (
    <li className="grid gap-1 px-2 py-2 sm:px-3">
      <div className="flex items-center gap-1">
        <label htmlFor={inputId} className="sr-only">
          Novo nome para {item}
        </label>
        <Input
          ref={inputRef}
          id={inputId}
          value={value}
          onChange={(e) => {
            setValue(e.target.value);
            if (error) setError('');
          }}
          onKeyDown={onKeyDown}
          readOnly={saving}
          aria-invalid={Boolean(error) || undefined}
          aria-describedby={error ? `${inputId}-erro` : `${inputId}-dica`}
          autoComplete="off"
          className="h-10 min-w-0 flex-1"
        />
        <IconButton label="Salvar" onClick={save} disabled={saving} className="text-success hover:text-success">
          {saving ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Check aria-hidden="true" />}
        </IconButton>
        <IconButton label="Cancelar" onClick={onStopEdit} disabled={saving}>
          <X aria-hidden="true" />
        </IconButton>
      </div>
      {error ? (
        <p id={`${inputId}-erro`} role="alert" className="text-xs font-medium text-destructive">
          {error}
        </p>
      ) : (
        <p id={`${inputId}-dica`} className="text-xs text-muted-foreground">
          Enter salva, Esc cancela.
        </p>
      )}
    </li>
  );
}

/** Linha normal: nome + Editar/Excluir. */
function ItemRow({ item, busy, renderItem, onStartEdit, onAskDelete }) {
  return (
    <li className="flex min-h-14 items-center gap-1 px-2 py-1 sm:px-3">
      <div className="min-w-0 flex-1 px-1 text-sm">
        {renderItem ? renderItem(item) : <span className="break-all">{item}</span>}
      </div>
      <IconButton label={`Editar ${item}`} onClick={onStartEdit} disabled={busy}>
        <Pencil aria-hidden="true" />
      </IconButton>
      <IconButton
        label={`Excluir ${item}`}
        onClick={onAskDelete}
        disabled={busy}
        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
      >
        <Trash2 aria-hidden="true" />
      </IconButton>
    </li>
  );
}

/**
 * Lista editável genérica (Localidades, Interfaces).
 *
 * - `items`: string[] (nomes).
 * - `onAdd(nome)`, `onRename(antigo, novo)`, `onDelete(nome)`: Promises; lançar Error com a mensagem
 *   para exibir. Quem chama atualiza a lista (sem mutação direta) só depois do sucesso.
 * - `deleteDescription(nome)`: texto do AlertDialog dizendo exatamente o que será apagado.
 * - `loading`, `error`, `onRetry`: estados de carregamento dentro do bloco.
 */
export function EditableList({
  items,
  loading = false,
  error = null,
  onRetry,
  onAdd,
  onRename,
  onDelete,
  addLabel = 'Adicionar',
  addPlaceholder,
  itemNoun = 'item',
  deleteDescription,
  emptyText = 'Nenhum item cadastrado.',
  renderItem,
  disabled = false,
}) {
  const addId = useId();
  const [editingState, setEditing] = useState(null);
  const [toDelete, setToDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);
  // Se o item em edição sumiu da lista (recarga, exclusão), simplesmente não há edição.
  const editing = editingState !== null && items.includes(editingState) ? editingState : null;

  const confirmDelete = async (event) => {
    event.preventDefault(); // Mantém o AlertDialog aberto enquanto exclui
    if (!toDelete) return;
    setDeleting(true);
    try {
      await onDelete(toDelete);
      toast.success(`${capitalize(itemNoun)} "${toDelete}" excluída.`);
      setToDelete(null);
    } catch (err) {
      toast.error(err.message || `Não foi possível excluir a ${itemNoun}.`);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="grid gap-4">
      <AddRow
        id={addId}
        label={addLabel}
        placeholder={addPlaceholder}
        items={items}
        disabled={disabled || loading || Boolean(error)}
        onAdd={onAdd}
      />

      {error ? (
        <InlineError message={error} onRetry={onRetry} />
      ) : loading ? (
        <ul aria-busy="true" aria-label="Carregando" className="divide-y rounded-lg border">
          {[0, 1, 2].map((i) => (
            <li key={i} className="flex min-h-14 items-center gap-2 px-3">
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="size-8" />
              <Skeleton className="size-8" />
            </li>
          ))}
        </ul>
      ) : items.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          {emptyText}
        </p>
      ) : (
        <ul className="divide-y rounded-lg border">
          {items.map((item) =>
            editing === item ? (
              <EditRow key={item} item={item} items={items} onStopEdit={() => setEditing(null)} onRename={onRename} />
            ) : (
              <ItemRow
                key={item}
                item={item}
                busy={disabled || editing !== null}
                renderItem={renderItem}
                onStartEdit={() => setEditing(item)}
                onAskDelete={() => setToDelete(item)}
              />
            )
          )}
        </ul>
      )}

      <AlertDialog open={toDelete !== null} onOpenChange={(open) => !open && !deleting && setToDelete(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              Excluir {itemNoun} &quot;{toDelete}&quot;?
            </AlertDialogTitle>
            <AlertDialogDescription>
              {toDelete && deleteDescription ? deleteDescription(toDelete) : 'Esta ação não pode ser desfeita.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>Cancelar</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete} disabled={deleting}>
              {deleting && <Loader2 className="animate-spin" aria-hidden="true" />}
              Excluir
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function capitalize(text) {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
