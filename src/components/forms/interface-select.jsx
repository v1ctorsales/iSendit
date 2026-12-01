import { useMemo } from 'react';
import { splitAlias } from '@/lib/interfaces';
import { Combobox } from './combobox';

/**
 * Interface da localidade. Exibe o nome sem "(alias: X)" e o alias como texto secundário;
 * o valor continua o nome original (é o que o backend espera e limpa no script).
 */
export function InterfaceSelect({ interfaces, ...props }) {
  const options = useMemo(
    () =>
      interfaces.map((i) => {
        const { nome, alias } = splitAlias(i.nome);
        return { value: i.nome, label: nome, description: alias ? `alias: ${alias}` : undefined };
      }),
    [interfaces]
  );
  return (
    <Combobox
      options={options}
      placeholder="Selecione uma interface"
      searchPlaceholder="Buscar interface ou alias…"
      emptyText="Nenhuma interface encontrada."
      {...props}
    />
  );
}
