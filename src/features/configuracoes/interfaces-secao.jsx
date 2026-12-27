import { useCallback, useMemo } from 'react';
import { toast } from 'sonner';
import { EditableList } from '@/components/editable-list';
import { InterfaceBadge } from '@/components/forms/interface-badge';
import { PendenteBadge } from '@/components/forms/pendente-badge';
import { Badge } from '@/components/ui/badge';
import { useInterfacesCadastradas } from '@/features/rede/hooks';
import { useCriarItem, useExcluirItem, useRenomearItem } from '@/features/rede/mutations';
import { useI18n } from '@/i18n';
import { splitAlias } from '@/lib/interfaces';

const TYPE = 'interfaces';

function InterfaceLabel({ nome, tipo, membros, pendente }) {
  const { t } = useI18n();
  const { nome: base, alias } = splitAlias(nome);
  return (
    <span className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
      <span className="font-mono text-[13px] break-all">{base}</span>
      <InterfaceBadge tipo={tipo} membros={membros} />
      <PendenteBadge pendente={pendente} dica={t('configuracoes.interfaces.tunelDeChamado')} />
      {alias && (
        <Badge variant="outline" className="max-w-full truncate font-normal">
          {t('configuracoes.interfaces.alias', { alias })}
        </Badge>
      )}
    </span>
  );
}

/** Interfaces e zonas de uma localidade (seção do painel da localidade; antes era a aba Interfaces). */
export function InterfacesSecao({ localidade }) {
  const { t } = useI18n();
  const interfaces = useInterfacesCadastradas(localidade);
  const nomes = useMemo(() => interfaces.data.map((i) => i.nome), [interfaces.data]);
  // Zona e zona SD-WAN (T0) com o selo e os membros; túnel com o selo VPN (024). Cadastradas à mão: interface comum.
  const porNome = useMemo(() => new Map(interfaces.data.map((i) => [i.nome, i])), [interfaces.data]);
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
    <div className="grid gap-4">
      <p className="text-sm text-muted-foreground">{t('configuracoes.interfaces.descricao')}</p>
      <EditableList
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
        renderItem={(nome) => <InterfaceLabel {...porNome.get(nome)} nome={nome} />}
        isLocked={(nome) => Boolean(porNome.get(nome)?.pendente)}
        deleteTitle={(nome) => t('configuracoes.interfaces.tituloExcluir', { nome })}
        deleteDescription={(nome) => t('configuracoes.interfaces.excluirDescricao', { nome, localidade })}
        deletedMessage={(nome) => t('configuracoes.interfaces.excluida', { nome })}
        deleteError={t('configuracoes.interfaces.erroExcluir')}
      />
    </div>
  );
}
