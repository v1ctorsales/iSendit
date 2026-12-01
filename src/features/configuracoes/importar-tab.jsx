import { useState } from 'react';
import { FileUp, MapPin, Upload } from 'lucide-react';
import { FormSection, InlineError } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useEmpresaDona, useLocalidades } from '@/features/rede/hooks';
import { ComoExportar, ImportarDialog } from './importar-dialog';

export function ImportarTab() {
  const empresa = useEmpresaDona();
  const { data, loading, error, reload } = useLocalidades();
  // A localidade fica guardada ao fechar, para o título não sumir durante a animação.
  const [alvo, setAlvo] = useState('');
  const [open, setOpen] = useState(false);

  return (
    <FormSection
      title="Importar config do FortiGate"
      icon={FileUp}
      description="Lê zonas, interfaces (com alias), firewall address e addrgrp da saída do console e grava na localidade."
    >
      <ComoExportar />

      {error ? (
        <InlineError message={error} onRetry={reload} />
      ) : loading ? (
        <ul className="grid gap-3 sm:grid-cols-2" aria-busy="true" aria-label="Carregando localidades">
          {[0, 1].map((i) => (
            <li key={i} className="flex items-center gap-3 rounded-lg border p-3">
              <Skeleton className="size-9" />
              <Skeleton className="h-4 flex-1" />
              <Skeleton className="h-9 w-28" />
            </li>
          ))}
        </ul>
      ) : data.length === 0 ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          Nenhuma localidade cadastrada. Crie uma na aba Localidades para importar o config.
        </p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2">
          {data.map(({ nome }) => (
            <li key={nome} className="flex min-w-0 items-center gap-3 rounded-lg border bg-card p-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-secondary text-secondary-foreground">
                <MapPin className="size-4" aria-hidden="true" />
              </span>
              <span className="min-w-0 flex-1 text-sm font-medium break-words">{nome}</span>
              <Button
                type="button"
                variant="outline"
                className="h-10"
                onClick={() => {
                  setAlvo(nome);
                  setOpen(true);
                }}
                aria-label={`Importar config para ${nome}`}
              >
                <Upload aria-hidden="true" />
                <span className="sm:hidden">Importar</span>
                <span className="max-sm:hidden">Importar config</span>
              </Button>
            </li>
          ))}
        </ul>
      )}

      <ImportarDialog localidade={alvo} empresa={empresa} open={open} onOpenChange={setOpen} />
    </FormSection>
  );
}
