import { useCallback, useMemo } from 'react';
import { MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { EditableList } from '@/components/editable-list';
import { FormSection } from '@/components/forms/form-layout';
import { useEmpresaDona, useLocalidades } from '@/features/rede/hooks';
import { criarItem, excluirItem, renomearItem } from '@/features/rede/api';

const TYPE = 'localidades';

export function LocalidadesTab() {
  const empresa = useEmpresaDona();
  const { data, loading, error, reload, mutate } = useLocalidades();
  const nomes = useMemo(() => data.map((l) => l.nome), [data]);

  const onAdd = useCallback(
    async (nome) => {
      await criarItem({ type: TYPE, nome, empresa });
      mutate((list) => [...list, { nome }]);
      toast.success(`Localidade "${nome}" adicionada.`);
    },
    [empresa, mutate]
  );

  const onRename = useCallback(
    async (oldName, newName) => {
      await renomearItem({ type: TYPE, oldName, newName, empresa });
      mutate((list) => list.map((l) => (l.nome === oldName ? { ...l, nome: newName } : l)));
      toast.success(`Localidade renomeada para "${newName}".`);
    },
    [empresa, mutate]
  );

  const onDelete = useCallback(
    async (nome) => {
      await excluirItem({ type: TYPE, nome, empresa });
      mutate((list) => list.filter((l) => l.nome !== nome));
    },
    [empresa, mutate]
  );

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
          `A localidade "${nome}" será apagada e as interfaces desta localidade também serão apagadas. Esta ação não pode ser desfeita.`
        }
      />
    </FormSection>
  );
}
