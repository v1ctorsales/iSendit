import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Network } from 'lucide-react';
import { toast } from 'sonner';
import { EditableList } from '@/components/editable-list';
import { FormField, FormSection, InlineError } from '@/components/forms/form-layout';
import { splitAlias } from '@/lib/interfaces';
import { LocalidadeSelect } from '@/components/forms/localidade-select';
import { Badge } from '@/components/ui/badge';
import { useInterfacesCadastradas, useLocalidades } from '@/features/rede/hooks';
import { useCriarItem, useExcluirItem, useRenomearItem } from '@/features/rede/mutations';
import { useI18n } from '@/i18n';

const TYPE = 'interfaces';

function InterfaceLabel({ nome }) {
  const { t } = useI18n();
  const { nome: base, alias } = splitAlias(nome);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-mono text-[13px] break-all">{base}</span>
      {alias && (
        <Badge variant="outline" className="max-w-full truncate font-normal">
          {t('configuracoes.interfaces.alias', { alias })}
        </Badge>
      )}
    </span>
  );
}

export function InterfacesTab() {
  const { t } = useI18n();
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
  const nomes = useMemo(() => interfaces.data.map((i) => i.nome), [interfaces.data]);
  const { mutateAsync: criar } = useCriarItem(TYPE);
  const { mutateAsync: renomear } = useRenomearItem(TYPE);
  const { mutateAsync: excluir } = useExcluirItem(TYPE);

  const onAdd = useCallback(
    async (nome) => {
      await criar({ nome, localidade });
      toast.success(t('configuracoes.interfaces.adicionada', { nome, localidade }));
    },
    [localidade, criar, t]
  );

  const onRename = useCallback(
    async (oldName, newName) => {
      await renomear({ oldName, newName, localidade });
      toast.success(t('configuracoes.interfaces.renomeada', { nome: newName }));
    },
    [localidade, renomear, t]
  );

  const onDelete = useCallback((nome) => excluir({ nome, localidade }), [localidade, excluir]);

  return (
    <FormSection
      title={t('configuracoes.abas.interfaces')}
      icon={Network}
      description={t('configuracoes.interfaces.descricao')}
    >
      <FormField id="cfg-if-localidade" label={t('configuracoes.interfaces.localidade')}>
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
            ? t('configuracoes.interfaces.semLocalidades')
            : t('configuracoes.interfaces.escolhaLocalidade')}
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
          addLabel={t('configuracoes.interfaces.nova', { localidade })}
          addPlaceholder={t('configuracoes.interfaces.placeholder')}
          emptyText={t('configuracoes.interfaces.vazio')}
          renderItem={(nome) => <InterfaceLabel nome={nome} />}
          deleteTitle={(nome) => t('configuracoes.interfaces.tituloExcluir', { nome })}
          deleteDescription={(nome) => t('configuracoes.interfaces.excluirDescricao', { nome, localidade })}
          deletedMessage={(nome) => t('configuracoes.interfaces.excluida', { nome })}
          deleteError={t('configuracoes.interfaces.erroExcluir')}
        />
      )}
    </FormSection>
  );
}
