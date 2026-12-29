import { ArrowRightLeft, Info } from 'lucide-react';
import { Combobox } from '@/components/forms/combobox';
import { FormField, FormSection } from '@/components/forms/form-layout';
import { fieldIds } from '@/components/forms/field-utils';
import { PendenteBadge } from '@/components/forms/pendente-badge';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { useI18n } from '@/i18n';
import { OPCOES_NAT } from '@/lib/nat';
import { cn } from '@/lib/utils';
import { ID_NAT_POOL } from './regra-estado';

/**
 * Seção NAT do formulário de regra (023), só com a ação Permitir: Sem NAT, IP da interface de saída ou IP pool (campo
 * restrito aos pools da localidade).
 *
 * - situacao (`situacaoDoNat`): `central_nat` = só o aviso, sem opções; `reimportar` = pool desabilitado, com o motivo;
 *   null (carregando) = pool desabilitado.
 * - pools: sugestões do inventário (`sugestoesDoCampo(objetos, 'ippool')`).
 * - comNovoObjeto(controle): põe o botão Novo objeto ao lado do campo. compacto: as opções numa coluna só.
 */
export function NatSecao({
  opcao,
  onOpcao,
  pool,
  onPool,
  pools,
  loading,
  situacao,
  erroPool,
  comNovoObjeto,
  compacto,
}) {
  const { t } = useI18n();
  const n = (chave) => t(`formularios.regra.nat.${chave}`);
  const poolLiberado = situacao === 'ok';

  if (situacao === 'central_nat') {
    return (
      <FormSection icon={ArrowRightLeft} title="NAT">
        <p role="status" className="flex items-start gap-2 text-sm text-muted-foreground">
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          {n('central')}
        </p>
      </FormSection>
    );
  }

  return (
    <FormSection icon={ArrowRightLeft} title="NAT" description={n('descricao')}>
      <RadioGroup
        value={opcao}
        onValueChange={onOpcao}
        aria-label="NAT"
        className={cn('grid gap-2', !compacto && 'md:grid-cols-3')}
      >
        {OPCOES_NAT.map((o) => {
          const desabilitada = o === 'pool' && !poolLiberado;
          return (
            <Label
              key={o}
              htmlFor={`regra-nat-${o}`}
              className={cn(
                'flex items-start gap-3 rounded-md border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5',
                desabilitada ? 'cursor-not-allowed' : 'cursor-pointer'
              )}
            >
              <RadioGroupItem
                id={`regra-nat-${o}`}
                value={o}
                disabled={desabilitada}
                className="mt-0.5"
                aria-describedby={`regra-nat-${o}-ajuda`}
              />
              <span className="grid gap-1">
                <span className={cn('text-sm font-medium', desabilitada && 'opacity-50')}>{n(`opcoes.${o}`)}</span>
                <span id={`regra-nat-${o}-ajuda`} className="text-xs text-muted-foreground">
                  {o === 'pool' && situacao === 'reimportar' ? n('reimportar') : n(`ajudas.${o}`)}
                </span>
              </span>
            </Label>
          );
        })}
      </RadioGroup>
      {opcao === 'pool' && (
        <FormField id={ID_NAT_POOL} label={n('pool')} required error={erroPool}>
          {comNovoObjeto(
            <Combobox
              id={ID_NAT_POOL}
              value={pool}
              onChange={onPool}
              options={pools.map((o) => ({
                value: o.nome,
                label: o.nome,
                description: o.info,
                badge: o.pendente ? <PendenteBadge pendente={o.pendente} estatico className="shrink-0" /> : undefined,
              }))}
              placeholder={n('escolhaPool')}
              emptyText={n('semPools')}
              loading={loading}
              disabled={!poolLiberado}
              invalid={Boolean(erroPool)}
              aria-describedby={fieldIds(ID_NAT_POOL, { error: erroPool })}
            />
          )}
        </FormField>
      )}
    </FormSection>
  );
}
