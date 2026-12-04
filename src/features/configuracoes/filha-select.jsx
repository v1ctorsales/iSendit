import { useMemo } from 'react';
import { Combobox } from '@/components/forms/combobox';
import { useI18n } from '@/i18n';

/**
 * Cliente (empresa Filha) da localidade: Combobox com busca pelo nome (e-mail como descrição, e "Convite pendente"
 * para quem ainda não criou a senha). `filhas` vem do useMe().
 */
export function FilhaSelect({ filhas, ...props }) {
  const { t } = useI18n();
  const options = useMemo(
    () =>
      filhas.map((f) => ({
        value: f.uuid,
        label: f.nome || t('app.semNome'),
        description:
          [f.email, f.status && f.status !== 'ativo' ? t('configuracoes.localidades.convitePendente') : null]
            .filter(Boolean)
            .join(' · ') || undefined,
      })),
    [filhas, t]
  );
  return (
    <Combobox
      options={options}
      placeholder={t('configuracoes.localidades.escolhaFilha')}
      searchPlaceholder={t('configuracoes.localidades.buscarFilha')}
      emptyText={t('configuracoes.localidades.nenhumaFilhaEncontrada')}
      {...props}
    />
  );
}
