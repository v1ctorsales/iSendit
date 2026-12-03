import { useCallback, useMemo } from 'react';
import { MapPin } from 'lucide-react';
import { toast } from 'sonner';
import { EditableList } from '@/components/editable-list';
import { FormSection } from '@/components/forms/form-layout';
import { useLocalidades } from '@/features/rede/hooks';
import { useCriarItem, useExcluirItem, useRenomearItem } from '@/features/rede/mutations';
import { useI18n } from '@/i18n';

const TYPE = 'localidades';

export function LocalidadesTab() {
  const { t } = useI18n();
  const { data, loading, error, reload } = useLocalidades();
  const nomes = useMemo(() => data.map((l) => l.nome), [data]);
  const { mutateAsync: criar } = useCriarItem(TYPE);
  const { mutateAsync: renomear } = useRenomearItem(TYPE);
  const { mutateAsync: excluir } = useExcluirItem(TYPE);

  const onAdd = useCallback(
    async (nome) => {
      await criar({ nome });
      toast.success(t('configuracoes.localidades.adicionada', { nome }));
    },
    [criar, t]
  );

  const onRename = useCallback(
    async (oldName, newName) => {
      await renomear({ oldName, newName });
      toast.success(t('configuracoes.localidades.renomeada', { nome: newName }));
    },
    [renomear, t]
  );

  const onDelete = useCallback((nome) => excluir({ nome }), [excluir]);

  return (
    <FormSection
      title={t('configuracoes.abas.localidades')}
      icon={MapPin}
      description={t('configuracoes.localidades.descricao')}
    >
      <EditableList
        items={nomes}
        loading={loading}
        error={error}
        onRetry={reload}
        onAdd={onAdd}
        onRename={onRename}
        onDelete={onDelete}
        addLabel={t('configuracoes.localidades.nova')}
        addPlaceholder={t('configuracoes.localidades.placeholder')}
        emptyText={t('configuracoes.localidades.vazio')}
        deleteTitle={(nome) => t('configuracoes.localidades.tituloExcluir', { nome })}
        deleteDescription={(nome) => t('configuracoes.localidades.excluirDescricao', { nome })}
        deletedMessage={(nome) => t('configuracoes.localidades.excluida', { nome })}
        deleteError={t('configuracoes.localidades.erroExcluir')}
      />
    </FormSection>
  );
}
