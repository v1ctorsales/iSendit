import { useMemo } from 'react';
import { useI18n } from '@/i18n';
import { Combobox } from './combobox';

/** Localidade da empresa Pai. `localidades` vem de useLocalidades(): [{ nome }]. */
export function LocalidadeSelect({ localidades, ...props }) {
  const { t } = useI18n();
  const options = useMemo(() => localidades.map((l) => ({ value: l.nome, label: l.nome })), [localidades]);
  return (
    <Combobox
      options={options}
      placeholder={t('formularios.seletores.localidade')}
      searchPlaceholder={t('formularios.seletores.buscarLocalidade')}
      emptyText={t('formularios.seletores.nenhumaLocalidade')}
      {...props}
    />
  );
}
