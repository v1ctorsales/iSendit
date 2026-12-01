import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Network } from 'lucide-react';
import { toast } from 'sonner';
import { EditableList } from '@/components/editable-list';
import { FormField, FormSection, InlineError } from '@/components/forms/form-layout';
import { splitAlias } from '@/lib/interfaces';
import { LocalidadeSelect } from '@/components/forms/localidade-select';
import { Badge } from '@/components/ui/badge';
import { useEmpresaDona, useInterfacesCadastradas, useLocalidades } from '@/features/rede/hooks';
import { criarItem, excluirItem, renomearItem } from '@/features/rede/api';

const TYPE = 'interfaces';

function InterfaceLabel({ nome }) {
  const { nome: base, alias } = splitAlias(nome);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-mono text-[13px] break-all">{base}</span>
      {alias && (
        <Badge variant="outline" className="max-w-full truncate font-normal">
          alias: {alias}
        </Badge>
      )}
    </span>
  );
}

export function InterfacesTab() {
  // Mesma empresa para ler e escrever (antes lia com empresaId e escrevia com uuid).
  const empresa = useEmpresaDona();
  const [params, setParams] = useSearchParams();
  const localidades = useLocalidades();

  // A localidade escolhida fica na URL (?localidade=) para o refresh manter.
  const pedida = params.get('localidade') || '';
  const localidade = localidades.data.some((l) => l.nome === pedida) ? pedida : '';

  const setLocalidade = (value) =>
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set('localidade', value);
        else next.delete('localidade');
        return next;
      },
      { replace: true }
    );

  const interfaces = useInterfacesCadastradas(localidade || null);
  const { mutate } = interfaces;
  const nomes = useMemo(() => interfaces.data.map((i) => i.nome), [interfaces.data]);

  const onAdd = useCallback(
    async (nome) => {
      await criarItem({ type: TYPE, nome, localidade, empresa });
      mutate((list) => [...list, { nome }]);
      toast.success(`Interface "${nome}" adicionada em ${localidade}.`);
    },
    [empresa, localidade, mutate]
  );

  const onRename = useCallback(
    async (oldName, newName) => {
      await renomearItem({ type: TYPE, oldName, newName, localidade, empresa });
      mutate((list) => list.map((i) => (i.nome === oldName ? { ...i, nome: newName } : i)));
      toast.success(`Interface renomeada para "${newName}".`);
    },
    [empresa, localidade, mutate]
  );

  const onDelete = useCallback(
    async (nome) => {
      await excluirItem({ type: TYPE, nome, localidade, empresa });
      mutate((list) => list.filter((i) => i.nome !== nome));
    },
    [empresa, localidade, mutate]
  );

  return (
    <FormSection
      title="Interfaces"
      icon={Network}
      description="Interfaces e zonas de cada localidade. As interfaces any e virtual-wan-link são sempre oferecidas nos formulários."
    >
      <FormField id="cfg-if-localidade" label="Localidade">
        {localidades.error ? (
          <InlineError message={localidades.error} onRetry={localidades.reload} />
        ) : (
          <LocalidadeSelect
            id="cfg-if-localidade"
            localidades={localidades.data}
            loading={localidades.loading}
            value={localidade}
            onChange={setLocalidade}
          />
        )}
      </FormField>

      {!localidade ? (
        <p className="rounded-lg border border-dashed px-4 py-8 text-center text-sm text-muted-foreground">
          {!localidades.loading && !localidades.error && localidades.data.length === 0
            ? 'Cadastre uma localidade na aba Localidades para gerenciar as interfaces.'
            : 'Selecione uma localidade para ver e editar as interfaces.'}
        </p>
      ) : (
        <EditableList
          key={localidade}
          items={nomes}
          loading={interfaces.loading}
          error={interfaces.error}
          onRetry={interfaces.reload}
          onAdd={onAdd}
          onRename={onRename}
          onDelete={onDelete}
          addLabel={`Nova interface em ${localidade}`}
          addPlaceholder="Ex.: port1, wan1, LAN"
          itemNoun="interface"
          emptyText="Nenhuma interface cadastrada nesta localidade. Adicione acima ou importe o config na aba Importar."
          renderItem={(nome) => <InterfaceLabel nome={nome} />}
          deleteDescription={(nome) =>
            `A interface "${nome}" será removida da localidade ${localidade}. Regras já enviadas não são alteradas.`
          }
        />
      )}
    </FormSection>
  );
}
