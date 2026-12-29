import { useEffect, useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { FormField } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import {
  adicionarLinha,
  idsDaLinha,
  MAX_FAIXAS_POR_PROTOCOLO,
  MAX_LINHAS_SERVICO,
  mudarLinha,
  PROTOCOLOS_COM_PORTAS,
  removerLinha,
} from '@/lib/servico';

/**
 * Linhas de um serviço TCP/UDP/SCTP (ajuste da T0): protocolo, portas de destino e porta de origem opcional (só daquela
 * linha), "+ Adicionar protocolo" e remover (mínimo de 1 linha: o botão da última fica desabilitado). Pode haver várias
 * linhas do mesmo protocolo. As regras são as de `src/lib/servico.js`; os erros vêm do formulário (`errorFor`).
 */
export function ServicoLinhas({ linhas, onChange, errorFor, touch, described, compacto }) {
  const { t } = useI18n();
  const focarRef = useRef(null);

  // Depois de adicionar ou remover, o foco vai para as portas da linha nova / da linha que ficou no lugar.
  useEffect(() => {
    if (focarRef.current == null) return;
    document.getElementById(idsDaLinha(focarRef.current).portas)?.focus();
    focarRef.current = null;
  }, [linhas]);

  const adicionar = () => {
    const novas = adicionarLinha(linhas);
    if (novas === linhas) return;
    focarRef.current = novas.at(-1).id;
    onChange(novas);
  };
  const remover = (id, indice) => {
    const novas = removerLinha(linhas, id);
    if (novas === linhas) return;
    focarRef.current = novas[Math.min(indice, novas.length - 1)].id;
    onChange(novas);
  };

  return (
    <div className="grid gap-3">
      <ol className="grid gap-3" aria-label={t('formularios.objeto.linhas.titulo')}>
        {linhas.map((linha, i) => {
          const ids = idsDaLinha(linha.id);
          const n = i + 1;
          const daLinha = (rotulo) => (
            <>
              {rotulo}
              <span className="sr-only"> ({t('formularios.objeto.linhas.linha', { n })})</span>
            </>
          );
          return (
            <li
              key={linha.id}
              className={cn(
                'grid gap-3 rounded-md border bg-background p-3',
                !compacto && 'sm:grid-cols-[7.5rem_minmax(0,1fr)_9rem_auto] sm:items-start'
              )}
            >
              <FormField id={ids.protocolo} label={daLinha(t('formularios.objeto.protocolo'))}>
                <Select
                  value={linha.protocolo}
                  onValueChange={(valor) => onChange(mudarLinha(linhas, linha.id, 'protocolo', valor))}
                >
                  <SelectTrigger id={ids.protocolo} className="h-10 w-full font-mono">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {PROTOCOLOS_COM_PORTAS.map((p) => (
                      <SelectItem key={p} value={p} className="font-mono">
                        {p}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </FormField>
              <FormField
                id={ids.portas}
                label={daLinha(t('formularios.objeto.portas'))}
                required
                help={i === 0 ? t('formularios.objeto.portasAjuda', { max: MAX_FAIXAS_POR_PROTOCOLO }) : undefined}
                error={errorFor(ids.portas)}
              >
                <Input
                  id={ids.portas}
                  value={linha.portas}
                  onChange={(e) => onChange(mudarLinha(linhas, linha.id, 'portas', e.target.value))}
                  onBlur={touch(ids.portas)}
                  placeholder={t('formularios.objeto.portasPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                  className="h-10 font-mono"
                  aria-invalid={Boolean(errorFor(ids.portas)) || undefined}
                  aria-describedby={described(ids.portas, i === 0)}
                />
              </FormField>
              <FormField
                id={ids.portaOrigem}
                label={daLinha(t('formularios.objeto.portaOrigem'))}
                help={i === 0 ? t('formularios.objeto.portaOrigemAjuda') : undefined}
                error={errorFor(ids.portaOrigem)}
              >
                <Input
                  id={ids.portaOrigem}
                  value={linha.portaOrigem}
                  maxLength={11}
                  onChange={(e) => onChange(mudarLinha(linhas, linha.id, 'portaOrigem', e.target.value))}
                  onBlur={touch(ids.portaOrigem)}
                  placeholder={t('formularios.objeto.portaOrigemPlaceholder')}
                  autoComplete="off"
                  spellCheck={false}
                  className="h-10 font-mono"
                  aria-invalid={Boolean(errorFor(ids.portaOrigem)) || undefined}
                  aria-describedby={described(ids.portaOrigem, i === 0)}
                />
              </FormField>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className={cn(
                  'size-10 justify-self-end text-muted-foreground hover:text-destructive',
                  !compacto && 'sm:mt-[1.375rem]'
                )}
                disabled={linhas.length <= 1}
                onClick={() => remover(linha.id, i)}
                aria-label={t('formularios.objeto.linhas.remover', { n, protocolo: linha.protocolo })}
                title={linhas.length <= 1 ? t('formularios.objeto.linhas.minimo') : undefined}
              >
                <Trash2 aria-hidden="true" />
              </Button>
            </li>
          );
        })}
      </ol>
      <Button
        type="button"
        variant="outline"
        className="h-10 justify-self-start"
        onClick={adicionar}
        disabled={linhas.length >= MAX_LINHAS_SERVICO}
      >
        <Plus aria-hidden="true" />
        {t('formularios.objeto.linhas.adicionar')}
      </Button>
    </div>
  );
}
