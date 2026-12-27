import { useId, useState } from 'react';
import { AlertTriangle, CheckCircle2, FileText, Loader2, ShieldCheck, Upload, X } from 'lucide-react';
import { toast } from 'sonner';
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { Button } from '@/components/ui/button';
import { ScriptBlock } from '@/features/tarefas/components/script-block';
import { useInventarioStatus } from '@/features/rede/hooks';
import { CONTAGEM_IMPORT, IMPORT_MAX_BYTES, useImportarConfig } from '@/features/rede/mutations';
import { AvisoAmbar } from './aviso-ambar';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { SCRIPT_EXPORTACAO } from '@/config/fortigate';
import { estadoDoCentralNat } from '@/lib/nat';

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

/** Data e hora da importação no idioma da tela. */
const formatoData = { dateStyle: 'short', timeStyle: 'short' };

/** Quantos itens de cada categoria vieram do arquivo (só números: nomes de usuário não voltam do servidor). */
function ResumoImportacao({ contagem }) {
  const { t, formatarNumero } = useI18n();
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {CONTAGEM_IMPORT.map((chave) => (
        <div key={chave} className="rounded-lg border px-3 py-2">
          <dt className="text-xs text-muted-foreground">{t(`configuracoes.importar.categorias.${chave}`)}</dt>
          <dd className="text-lg font-semibold tabular-nums">{formatarNumero(contagem[chave] ?? 0)}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Senhas não são lidas e o arquivo não é guardado. */
function AvisoPrivacidade() {
  const { t } = useI18n();
  return (
    <p className="flex items-start gap-2 text-xs text-muted-foreground">
      <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
      {t('configuracoes.importar.privacidade')}
    </p>
  );
}

/**
 * Importação do config de uma localidade, embutida na seção "Importar config" do painel da localidade
 * (antes era um Dialog aberto da aba Importar). Fases: escolher arquivo → importar (loading) → resumo.
 * Quem usa monta com `key={localidade}`: outra localidade começa do zero.
 */
export function ImportarConfig({ localidade }) {
  const { t, formatarNumero, formatarData } = useI18n();
  const inventario = useInventarioStatus(localidade);
  const inputId = useId();
  const [file, setFile] = useState(null);
  const [fileError, setFileError] = useState('');
  const [dragging, setDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState('');
  const { mutateAsync: importarConfig } = useImportarConfig();
  const [result, setResult] = useState(null);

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

  const recomecar = () => {
    setResult(null);
    setFile(null);
    setFileError('');
    setError('');
  };

  if (result) {
    return (
      <div className="grid gap-3" role="status">
        <div className="flex items-start gap-2 rounded-lg border border-success/30 bg-success/10 px-3 py-2.5 text-sm">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
          <p>{t('configuracoes.importar.importado', { arquivo: file?.name ?? '', localidade })}</p>
        </div>
        {result.importadoEm && (
          <p className="text-sm text-muted-foreground">
            {t('configuracoes.importar.ultimaImportacao', { data: formatarData(result.importadoEm, formatoData) })}
          </p>
        )}
        <p className="text-sm">
          {t('configuracoes.importar.ngfwModo', {
            modo: t(`configuracoes.importar.ngfwModos.${result.ngfwModo ?? 'profile-based'}`),
          })}
        </p>
        <p className="text-sm">
          {t('configuracoes.importar.centralNat', {
            estado: t(`configuracoes.localidades.centralNat.${estadoDoCentralNat(result.centralNat)}`),
          })}
        </p>
        {result.centralNat === null && <AvisoAmbar>{t('configuracoes.importar.semNat')}</AvisoAmbar>}
        {!result.settingsPresente && <AvisoAmbar>{t('configuracoes.importar.semSettings')}</AvisoAmbar>}
        <ResumoImportacao contagem={result.contagem} />
        {/* Todo FortiGate tem serviços; zero nomes de regras pode ser legítimo (firewall novo), por isso só avisa. */}
        {(result.contagem.servicos === 0 || result.contagem.regras === 0) && (
          <AvisoAmbar>{t('configuracoes.importar.confiraComandos')}</AvisoAmbar>
        )}
        {result.objetosDeTarefaMantidos > 0 && (
          <p className="rounded-lg border px-3 py-2.5 text-sm text-muted-foreground">
            {t('configuracoes.importar.mantidos', { n: result.objetosDeTarefaMantidos })}
          </p>
        )}
        <Button type="button" variant="outline" className="h-11 justify-self-start sm:h-10" onClick={recomecar}>
          <Upload aria-hidden="true" />
          {t('configuracoes.importar.outroArquivo')}
        </Button>
      </div>
    );
  }

  const importadoEm = inventario.data?.importadoEm;

  return (
    <div className="grid gap-4">
      {inventario.data && (
        <p className="text-sm text-muted-foreground">
          {importadoEm
            ? t('configuracoes.importar.ultimaImportacao', { data: formatarData(importadoEm, formatoData) })
            : t('configuracoes.importar.nuncaImportado')}
        </p>
      )}
      <div
        role="note"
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
            className="size-11 sm:size-9"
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

      <AvisoPrivacidade />

      <Button type="button" onClick={submit} disabled={!file || importing} className="h-11 justify-self-start sm:h-10">
        {importing ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Upload aria-hidden="true" />}
        {t(importing ? 'configuracoes.importar.importando' : 'configuracoes.importar.importarSubstituir')}
      </Button>

      <ComoExportar />
    </div>
  );
}

export { ComoExportar };
