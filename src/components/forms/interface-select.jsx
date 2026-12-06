import { useMemo } from 'react';
import { useI18n } from '@/i18n';
import { detalheDaInterface, splitAlias } from '@/lib/interfaces';
import { Combobox } from './combobox';
import { InterfaceBadge } from './interface-badge';

/**
 * Interface da localidade. Exibe o nome sem "(alias: X)" e o alias como texto secundário;
 * o valor continua o nome original (é o que o backend espera e limpa no script).
 * Zonas e zonas SD-WAN (T0): selo Zona / SD-WAN e os membros como texto secundário ("Zona SD-WAN: wan1, wan2"),
 * visível com mouse, teclado e toque. A pesquisa também acha a zona pelo nome de um membro.
 */
export function InterfaceSelect({ interfaces, ...props }) {
  const { t } = useI18n();
  const options = useMemo(
    () =>
      interfaces.map((i) => {
        const { nome, alias } = splitAlias(i.nome);
        const zona = detalheDaInterface(t, i.tipo, i.membros);
        return {
          value: i.nome,
          label: nome,
          badge: zona ? <InterfaceBadge tipo={i.tipo} membros={i.membros} estatico /> : undefined,
          description: zona ?? (alias ? `alias: ${alias}` : undefined),
        };
      }),
    [interfaces, t]
  );
  return (
    <Combobox
      options={options}
      placeholder={t('formularios.seletores.interface')}
      searchPlaceholder={t('formularios.seletores.buscarInterface')}
      emptyText={t('formularios.seletores.nenhumaInterface')}
      {...props}
    />
  );
}
