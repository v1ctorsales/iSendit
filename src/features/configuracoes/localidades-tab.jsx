import { useCallback, useMemo } from 'react';
import { MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { EditableList } from '@/components/editable-list';
import { FormSection } from '@/components/forms/form-layout';
import { useLocalidades } from '@/features/rede/hooks';
import { useCriarItem, useExcluirItem, useRenomearItem } from '@/features/rede/mutations';

const TYPE = 'localidades';

export function LocalidadesTab() {
  const { data, loading, error, reload } = useLocalidades();
  const nomes = useMemo(() => data.map((l) => l.nome), [data]);
  const { mutateAsync: criar } = useCriarItem(TYPE);
  const { mutateAsync: renomear } = useRenomearItem(TYPE);
  const { mutateAsync: excluir } = useExcluirItem(TYPE);

  const onAdd = useCallback(
    async (nome) => {
      await criar({ nome });
      toast.success(`Localidade "${nome}" adicionada.`);
    },
    [criar]
  );

  const onRename = useCallback(
    async (oldName, newName) => {
      await renomear({ oldName, newName });
      toast.success(`Localidade renomeada para "${newName}".`);
    },
    [renomear]
  );

  const onDelete = useCallback((nome) => excluir({ nome }), [excluir]);

  return (
    <FormSection
      title="Localidades"
      icon={MapPin}
      description="Cada localidade é um firewall (site). As Filhas escolhem a localidade ao enviar regras e objetos."
    >
      <EditableList
        items={nomes}
        loading={loading}
        error={error}
        onRetry={reload}
        onAdd={onAdd}
        onRename={onRename}
        onDelete={onDelete}
        addLabel="Nova localidade"
        addPlaceholder="Ex.: Matriz, Filial SP"
        itemNoun="localidade"
        emptyText="Nenhuma localidade cadastrada. Adicione a primeira acima."
        deleteDescription={(nome) =>
          `A localidade "${nome}" será apagada junto com as interfaces e os objetos desta localidade (as tarefas continuam no histórico). Esta ação não pode ser desfeita.`
        }
      />
    </FormSection>
  );
}
