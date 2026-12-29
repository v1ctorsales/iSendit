import { useMemo } from 'react';
import { Combobox } from '@/components/forms/combobox';
import { FormField } from '@/components/forms/form-layout';
import { SelosDaInterface } from '@/components/forms/interface-select';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useI18n } from '@/i18n';
import { tuneisPorNome } from '@/lib/interfaces';
import { cn } from '@/lib/utils';
import { idDoCampoNat, mudarVip, PROTOCOLOS_VIP, TIPOS_IPPOOL } from '@/lib/nat';

/** Campo de texto curto (IP ou porta) com ajuda e erro. */
function CampoTexto({
  campo,
  label,
  help,
  value,
  onChange,
  placeholder,
  maxLength,
  realce,
  errorFor,
  touch,
  described,
}) {
  const id = idDoCampoNat(campo);
  const erro = errorFor(id);
  return (
    <FormField id={id} label={label} required realce={realce} help={help} error={erro}>
      <Input
        id={id}
        value={value}
        maxLength={maxLength}
        onChange={(e) => onChange(e.target.value)}
        onBlur={touch(id)}
        placeholder={placeholder}
        inputMode={campo.endsWith('port') ? 'text' : 'decimal'}
        autoComplete="off"
        spellCheck={false}
        className="h-10 font-mono"
        aria-invalid={Boolean(erro) || undefined}
        aria-describedby={described(id, Boolean(help))}
      />
    </FormField>
  );
}

/** Escolha entre poucos valores fixos (protocolo do VIP, tipo do pool). */
function Escolha({ id, label, value, onChange, valores }) {
  return (
    <div className="grid content-start gap-2">
      <Label id={`${id}-label`}>{label}</Label>
      <ToggleGroup
        type="single"
        variant="outline"
        aria-labelledby={`${id}-label`}
        value={value}
        onValueChange={(v) => v && onChange(v)}
        className="grid w-full grid-cols-2"
      >
        {valores.map((v) => (
          <ToggleGroupItem
            key={v}
            value={v}
            className="h-10 w-full font-mono data-[state=on]:border-primary/40 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
          >
            {v}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
    </div>
  );
}

/**
 * Campos de um VIP (023): IP externo e interno, interface externa (`interfaces`: nomes de `interfacesParaVip`, `any`
 * primeiro; `cadastradas`: as da localidade, para o selo dos túneis de VPN) e, com port forward, protocolo e portas (a interna acompanha a externa até ser editada).
 */
export function VipCampos({
  vip,
  onChange,
  interfaces,
  cadastradas,
  loading,
  disabled,
  errorFor,
  touch,
  described,
  compacto,
  realces,
}) {
  const { t } = useI18n();
  const n = (chave) => t(`formularios.objeto.nat.${chave}`);
  const set = (campo) => (valor) => onChange(mudarVip(vip, campo, valor));
  const comum = { errorFor, touch, described };
  const idInterface = idDoCampoNat('extintf');
  const opcoes = useMemo(() => {
    const tuneis = tuneisPorNome(cadastradas);
    const selo = (nome) => (tuneis.has(nome) ? <SelosDaInterface tipo="vpn" pendente={tuneis.get(nome)} /> : undefined);
    return interfaces.map((nome) => ({ value: nome, label: nome, badge: selo(nome) }));
  }, [interfaces, cadastradas]);
  return (
    <>
      <div className={cn('grid gap-4', !compacto && 'sm:grid-cols-2')}>
        <CampoTexto
          campo="extip"
          realce={realces?.has('vip.extip')}
          label={n('extip')}
          help={n('extipAjuda')}
          value={vip.extip}
          onChange={set('extip')}
          placeholder="200.1.1.10"
          maxLength={15}
          {...comum}
        />
        <CampoTexto
          campo="mappedip"
          realce={realces?.has('vip.mappedip')}
          label={n('mappedip')}
          help={n('mappedipAjuda')}
          value={vip.mappedip}
          onChange={set('mappedip')}
          placeholder="10.0.0.5"
          maxLength={15}
          {...comum}
        />
      </div>
      <FormField
        id={idInterface}
        realce={realces?.has('vip.extintf')}
        label={n('extintf')}
        required
        help={n('extintfAjuda')}
        error={errorFor(idInterface)}
        className="sm:max-w-md"
      >
        <Combobox
          id={idInterface}
          value={vip.extintf}
          onChange={set('extintf')}
          options={opcoes}
          placeholder={t('formularios.seletores.interface')}
          emptyText={t('formularios.regra.naoEncontradoInventario')}
          loading={loading}
          disabled={disabled}
          invalid={Boolean(errorFor(idInterface))}
          aria-describedby={described(idInterface, true)}
        />
      </FormField>
      <div className="flex items-start gap-3">
        <Switch
          id="obj-nat-portforward"
          checked={vip.portForward}
          onCheckedChange={set('portForward')}
          aria-describedby="obj-nat-portforward-ajuda"
        />
        <div className="grid gap-1">
          <Label htmlFor="obj-nat-portforward">{n('portForward')}</Label>
          <p id="obj-nat-portforward-ajuda" className="text-xs text-muted-foreground">
            {n('portForwardAjuda')}
          </p>
        </div>
      </div>
      {vip.portForward && (
        <div className={cn('grid gap-4', !compacto && 'sm:grid-cols-3')}>
          <Escolha
            id="obj-nat-protocolo"
            label={t('formularios.objeto.protocolo')}
            value={vip.protocolo}
            onChange={set('protocolo')}
            valores={PROTOCOLOS_VIP}
          />
          <CampoTexto
            campo="extport"
            realce={realces?.has('vip.extport')}
            label={n('extport')}
            help={n('portaAjuda')}
            value={vip.extport}
            onChange={set('extport')}
            placeholder="443"
            maxLength={11}
            {...comum}
          />
          <CampoTexto
            campo="mappedport"
            realce={realces?.has('vip.mappedport')}
            label={n('mappedport')}
            help={n('portaAjuda')}
            value={vip.mappedport}
            onChange={set('mappedport')}
            placeholder="443"
            maxLength={11}
            {...comum}
          />
        </div>
      )}
    </>
  );
}

/** Campos de um IP pool (023): tipo e a faixa de IPs. */
export function PoolCampos({ pool, onChange, errorFor, touch, described, compacto, realces }) {
  const { t } = useI18n();
  const n = (chave) => t(`formularios.objeto.nat.${chave}`);
  const set = (campo) => (valor) => onChange({ ...pool, [campo]: valor });
  const comum = { errorFor, touch, described };
  return (
    <>
      <div className="grid gap-2 sm:max-w-md">
        <Escolha
          id="obj-nat-tipo"
          label={n('tipoPool')}
          value={pool.tipo}
          onChange={set('tipo')}
          valores={TIPOS_IPPOOL}
        />
        <p className="text-xs text-muted-foreground">{n(`tiposPoolAjuda.${pool.tipo}`)}</p>
      </div>
      <div className={cn('grid gap-4', !compacto && 'sm:grid-cols-2')}>
        <CampoTexto
          campo="inicio"
          realce={realces?.has('ippool.inicio')}
          label={n('inicio')}
          value={pool.inicio}
          onChange={set('inicio')}
          placeholder="200.1.1.20"
          maxLength={15}
          {...comum}
        />
        <CampoTexto
          campo="fim"
          realce={realces?.has('ippool.fim')}
          label={n('fim')}
          help={n('fimAjuda')}
          value={pool.fim}
          onChange={set('fim')}
          placeholder="200.1.1.30"
          maxLength={15}
          {...comum}
        />
      </div>
    </>
  );
}
