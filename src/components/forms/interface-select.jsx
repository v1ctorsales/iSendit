import { useMemo } from 'react';
import { useI18n } from '@/i18n';
import { detalheDaInterface, splitAlias, TIPOS_ZONA } from '@/lib/interfaces';
import { Combobox } from './combobox';
import { InterfaceBadge } from './interface-badge';
import { PendenteBadge } from './pendente-badge';

/** Selos de uma opção de interface: Zona / SD-WAN / VPN e, no túnel de chamado aberto, "Pendente – chamado #N". */
export function SelosDaInterface({ tipo, membros, pendente, dicaPendente }) {
  if (!TIPOS_ZONA.includes(tipo) && tipo !== 'vpn') return null;
  return (
    <span className="flex min-w-0 items-center gap-1 overflow-hidden">
      <InterfaceBadge tipo={tipo} membros={membros} estatico />
      <PendenteBadge pendente={pendente} dica={dicaPendente} estatico />
    </span>
  );
}

/**
 * Interface da localidade. Exibe o nome sem "(alias: X)" e o alias como texto secundário;
 * o valor continua o nome original (é o que o backend espera e limpa no script).
 * Zonas e zonas SD-WAN (T0): selo Zona / SD-WAN e os membros como texto secundário ("Zona SD-WAN: wan1, wan2"),
 * visível com mouse, teclado e toque. Túnel de VPN (024): selo VPN, com o alias como nas comuns. A pesquisa também acha a zona pelo nome de um membro.
 */
export function InterfaceSelect({ interfaces, dicaPendente, ...props }) {
  const { t } = useI18n();
  const options = useMemo(
    () =>
      interfaces.map((i) => {
        const { nome, alias } = splitAlias(i.nome);
        const zona = TIPOS_ZONA.includes(i.tipo) ? detalheDaInterface(t, i.tipo, i.membros) : null;
        return {
          value: i.nome,
          label: nome,
          badge: (
            <SelosDaInterface tipo={i.tipo} membros={i.membros} pendente={i.pendente} dicaPendente={dicaPendente} />
          ),
          description: zona ?? (alias ? `alias: ${alias}` : undefined),
        };
      }),
    [interfaces, dicaPendente, t]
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
