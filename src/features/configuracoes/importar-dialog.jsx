import { useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, ChevronDown, FileText, Loader2, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { ScriptBlock } from '@/features/tarefas/components/script-block';
import { IMPORT_MAX_BYTES, useImportarConfig } from '@/features/rede/mutations';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { SCRIPT_EXPORTACAO } from '@/config/fortigate';

/** Tamanho do arquivo com o separador decimal do idioma (`formatarNumero` do useI18n). */
function formatBytes(bytes, formatarNumero) {
  const num = (n) => formatarNumero(n, { maximumFractionDigits: 1 });
  if (bytes < 1024) return `${num(bytes)} B`;
  if (bytes < 1024 * 1024) return `${num(bytes / 1024)} KB`;
  return `${num(bytes / 1024 / 1024)} MB`;
}

const isTxt = (file) => /\.txt$/i.test(file?.name ?? '');

function ComoExportar({ defaultOpen = false }) {
  const { t } = useI18n();
  const passos = t('configuracoes.importar.passos');
  return (
    <Accordion
      type="single"
      collapsible
      defaultValue={defaultOpen ? 'exportar' : undefined}
      className="rounded-lg border px-3"
    >
      <AccordionItem value="exportar">
        <AccordionTrigger className="py-3">{t('configuracoes.importar.comoExportar')}</AccordionTrigger>
        <AccordionContent className="grid gap-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground marker:font-medium marker:text-foreground">
            {passos.map((passo) => (
              <li key={passo}>{passo}</li>
            ))}
          </ol>
          <ScriptBlock script={SCRIPT_EXPORTACAO} formato="texto" />
        </AccordionContent>
      </AccordionItem>
    </Accordion>
  );
}

function ListaResumo({ titulo, itens }) {
  const [open, setOpen] = useState(false);
  return (
    <Collapsible open={open} onOpenChange={setOpen} className="rounded-lg border">
      <CollapsibleTrigger
        disabled={itens.length === 0}
        className="flex w-full items-center justify-between gap-3 rounded-lg px-3 py-2.5 text-left text-sm outline-none hover:bg-muted/50 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:cursor-default disabled:hover:bg-transparent"
      >
        <span>
          <span className="text-lg font-semibold tabular-nums">{itens.length}</span>{' '}
          <span className="text-muted-foreground">{titulo}</span>
        </span>
        {itens.length > 0 && (
          <ChevronDown
            className={cn('size-4 text-muted-foreground transition-transform', open && 'rotate-180')}
            aria-hidden="true"
          />
        )}
      </CollapsibleTrigger>
      <CollapsibleContent className="overflow-hidden data-[state=closed]:animate-collapsible-up data-[state=open]:animate-collapsible-down">
        <ul className="max-h-48 overflow-y-auto border-t px-3 py-2 font-mono text-xs">
          {itens.map((nome, i) => (
            <li key={`${nome}-${i}`} className="py-0.5 break-all">
              {nome}
            </li>
          ))}
        </ul>
      </CollapsibleContent>
    </Collapsible>
  );
}

/**
 * Importação do config de uma localidade.
 * Fases: escolher arquivo → importar (loading) → resumo.
 */
export function ImportarDialog({ localidade, open, onOpenChange }) {
  const { t, formatarNumero } = useI18n();
  const inputId = useId();
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const { mutateAsync: importarConfig } = useImportarConfig();
  const [result, setResult] = useState(null);

  // Estado limpo a cada abertura (ajuste durante o render, sem efeito).
  const [prevOpen, setPrevOpen] = useState(open);
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setFile(null);
      setFileError('');
      setDragging(false);
      setImporting(false);
      setError('');
      setResult(null);
    }
  }

  const choose = (candidate) => {
    setError('');
    if (!candidate) return;
    if (!isTxt(candidate)) {
      setFile(null);
      setFileError(t('configuracoes.importar.naoTxt', { arquivo: candidate.name }));
      return;
    }
    if (candidate.size === 0) {
      setFile(null);
      setFileError(t('configuracoes.importar.vazio'));
      return;
    }
    if (candidate.size > IMPORT_MAX_BYTES) {
      setFile(null);
      setFileError(
        t('configuracoes.importar.grande', {
          arquivo: candidate.name,
          tamanho: formatBytes(candidate.size, formatarNumero),
        })
      );
      return;
    }
    setFileError('');
    setFile(candidate);
  };

  const onDrop = (event) => {
    event.preventDefault();
    setDragging(false);
    if (importing) return;
    choose(event.dataTransfer.files?.[0]);
  };

  const submit = async () => {
    if (!file || importing) return;
    setImporting(true);
    setError('');
    try {
      const summary = await importarConfig({ file, localidade });
      setResult(summary);
      toast.success(t('configuracoes.importar.toast', { localidade }));
    } catch (err) {
      setError(err.message || t('app.erros.importar'));
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !importing && onOpenChange(next)}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{t('configuracoes.importar.dialogoTitulo', { localidade })}</DialogTitle>
          <DialogDescription>
            {t(result ? 'configuracoes.importar.concluidaDescricao' : 'configuracoes.importar.envieDescricao')}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="grid gap-3">
            <div className="flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2.5 text-sm">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <p>{t('configuracoes.importar.importado', { arquivo: file?.name ?? '', localidade })}</p>
            </div>
            <ListaResumo titulo={t('configuracoes.importar.resumoInterfaces')} itens={result.interfaces} />
            <ListaResumo titulo={t('configuracoes.importar.resumoObjetos')} itens={result.objetos} />
          </div>
        ) : (
          <div className="grid gap-4">
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-foreground"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <p>
                <strong className="text-destructive">{t('configuracoes.importar.substituiTitulo')}</strong>{' '}
                {t('configuracoes.importar.substituiTexto', { localidade })}
              </p>
            </div>

            {/* Área de arrastar e soltar; o input nativo fica acessível pelo label */}
            <label
              htmlFor={inputId}
              onDragOver={(e) => {
                e.preventDefault();
                if (!importing) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-lg border-2 border-dashed px-4 py-8 text-center transition-colors',
                'has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-[3px] has-[input:focus-visible]:ring-ring/50',
                dragging ? 'border-primary bg-primary/5' : 'border-input hover:bg-muted/50',
                importing && 'pointer-events-none opacity-60'
              )}
            >
              <Upload className="size-8 text-primary" aria-hidden="true" />
              <span className="text-sm font-medium">{t('configuracoes.importar.arraste')}</span>
              <span className="text-xs text-muted-foreground">{t('configuracoes.importar.cliqueEscolher')}</span>
              <input
                id={inputId}
                type="file"
                accept=".txt,text/plain"
                className="sr-only"
                disabled={importing}
                aria-describedby={fileError ? `${inputId}-erro` : undefined}
                onChange={(e) => {
                  choose(e.target.files?.[0]);
                  e.target.value = ''; // permite escolher o mesmo arquivo de novo
                }}
              />
            </label>

            {fileError && (
              <p id={`${inputId}-erro`} role="alert" className="text-xs font-medium text-destructive">
                {fileError}
              </p>
            )}

            {file && (
              <div className="flex items-center gap-3 rounded-lg border bg-muted/40 px-3 py-2">
                <FileText className="size-5 shrink-0 text-primary" aria-hidden="true" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">{file.name}</p>
                  <p className="text-xs text-muted-foreground">{formatBytes(file.size, formatarNumero)}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label={t('configuracoes.importar.removerArquivo')}
                  disabled={importing}
                  onClick={() => setFile(null)}
                >
                  <X aria-hidden="true" />
                </Button>
              </div>
            )}

            {error && (
              <p
                role="alert"
                className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
              >
                {error}
              </p>
            )}

            <ComoExportar />
          </div>
        )}

        <DialogFooter>
          {result ? (
            <Button type="button" onClick={() => onOpenChange(false)}>
              {t('configuracoes.importar.concluir')}
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={importing} onClick={() => onOpenChange(false)}>
                {t('app.cancelar')}
              </Button>
              <Button type="button" onClick={submit} disabled={!file || importing}>
                {importing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
                {t(importing ? 'configuracoes.importar.importando' : 'configuracoes.importar.importarSubstituir')}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export { ComoExportar };
