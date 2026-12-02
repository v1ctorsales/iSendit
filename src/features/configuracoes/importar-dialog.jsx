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
import { cn } from '@/lib/utils';
import { SCRIPT_EXPORTACAO } from '@/config/fortigate';

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

const isTxt = (file) => /\.txt$/i.test(file?.name ?? '');

function ComoExportar({ defaultOpen = false }) {
  return (
    <Accordion
      type="single"
      collapsible
      defaultValue={defaultOpen ? 'exportar' : undefined}
      className="rounded-lg border px-3"
    >
      <AccordionItem value="exportar">
        <AccordionTrigger className="py-3">Como exportar do FortiGate</AccordionTrigger>
        <AccordionContent className="grid gap-3">
          <ol className="list-decimal space-y-1 pl-5 text-sm text-muted-foreground marker:font-medium marker:text-foreground">
            <li>Abra o CLI Console do FortiGate (ou conecte por SSH).</li>
            <li>Cole e execute os comandos abaixo.</li>
            <li>
              Copie toda a saída e salve em um arquivo <strong className="text-foreground">.txt</strong>.
            </li>
            <li>Importe o arquivo aqui, na localidade correspondente.</li>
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
      setFileError(`"${candidate.name}" não é um arquivo .txt. Selecione a saída do console salva em .txt.`);
      return;
    }
    if (candidate.size === 0) {
      setFile(null);
      setFileError('O arquivo está vazio.');
      return;
    }
    if (candidate.size > IMPORT_MAX_BYTES) {
      setFile(null);
      setFileError(
        `"${candidate.name}" tem ${formatBytes(candidate.size)}; o limite é 4 MB. Exporte só as seções do passo a passo abaixo.`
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
      toast.success(`Config importado em ${localidade}.`);
    } catch (err) {
      setError(err.message || 'Erro ao importar o arquivo.');
    } finally {
      setImporting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => !importing && onOpenChange(next)}>
      <DialogContent className="max-h-[calc(100svh-2rem)] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>Importar config: {localidade}</DialogTitle>
          <DialogDescription>
            {result
              ? 'Importação concluída. Confira o que foi gravado.'
              : 'Envie a saída do console do FortiGate (.txt) desta localidade.'}
          </DialogDescription>
        </DialogHeader>

        {result ? (
          <div className="grid gap-3">
            <div className="flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2.5 text-sm">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
              <p>
                <strong>{file?.name}</strong> importado. As interfaces e os objetos de {localidade} foram substituídos.
              </p>
            </div>
            <ListaResumo titulo="interfaces e zonas importadas" itens={result.interfaces} />
            <ListaResumo titulo="objetos (address e addrgrp) importados" itens={result.objetos} />
          </div>
        ) : (
          <div className="grid gap-4">
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2.5 text-sm text-foreground"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-destructive" aria-hidden="true" />
              <p>
                <strong className="text-destructive">A importação substitui os dados atuais.</strong> Todas as
                interfaces e todos os objetos cadastrados em <strong>{localidade}</strong> serão apagados e trocados
                pelos do arquivo.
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
              <span className="text-sm font-medium">Arraste o arquivo .txt aqui</span>
              <span className="text-xs text-muted-foreground">ou clique para escolher</span>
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
                  <p className="text-xs text-muted-foreground">{formatBytes(file.size)}</p>
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  aria-label="Remover arquivo"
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
              Concluir
            </Button>
          ) : (
            <>
              <Button type="button" variant="outline" disabled={importing} onClick={() => onOpenChange(false)}>
                Cancelar
              </Button>
              <Button type="button" onClick={submit} disabled={!file || importing}>
                {importing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
                {importing ? 'Importando…' : 'Importar e substituir'}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export { ComoExportar };
