import { useMemo } from 'react';
import { Combobox } from './combobox';

/** Localidade da empresa Pai. `localidades` vem de useLocalidades(): [{ nome }]. */
export function LocalidadeSelect({ localidades, ...props }) {
  const options = useMemo(
    () => localidades.map((l) => ({ value: l.nome, label: l.nome })),
    [localidades]
  );
  return (
    <Combobox
      options={options}
      placeholder="Selecione uma localidade"
      searchPlaceholder="Buscar localidade…"
      emptyText="Nenhuma localidade encontrada."
      {...props}
    />
  );
}
