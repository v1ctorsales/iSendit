import { ChevronDown, KeyRound, RotateCcw } from 'lucide-react';
import { fieldIds } from '@/components/forms/field-utils';
import { FormField, FormSection } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import {
  criptoMudou,
  DPDS,
  GRUPOS_DH,
  propostasDoIke,
  resumoDaCripto,
  rotuloDaProposta,
  SELETORES,
  VERSOES_IKE,
} from '@/lib/vpn';

/** Lista fechada. `valor` pode ser número (IKE e DH): o Select só trabalha com texto. */
function Opcoes({ campo, label, valor, opcoes, rotulo = String, onChange, realces }) {
  const id = `vpn-${campo}`;
  return (
    <FormField id={id} label={label} realce={realces?.has(campo)}>
      <Select value={String(valor)} onValueChange={(v) => onChange(opcoes.find((o) => String(o) === v))}>
        <SelectTrigger id={id} className="h-10 w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent position="popper">
          {opcoes.map((o) => (
            <SelectItem key={o} value={String(o)}>
              {rotulo(o)}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </FormField>
  );
}

/**
 * Parâmetros de criptografia da VPN (T2): recolhida, com o resumo do que vale.
 *
 * - onChange(campo, valor) (a troca de IKE ajusta as propostas em `mudarCripto`); onPadrao: volta tudo ao padrão.
 * - erroDe(campo): mensagem do campo (as keylifes). compacto / realces: Pedir com IA (uma coluna; campos em destaque).
 */
export function CriptoSecao({ form, onChange, onPadrao, aberta, onAberta, erroDe, compacto = false, realces }) {
  const { t } = useI18n();
  const c = (chave) => t(`formularios.vpn.cripto.${chave}`);
  const colunas = cn('grid gap-4', !compacto && 'sm:grid-cols-3');
  const mudar = (campo) => (valor) => onChange(campo, valor);

  const fase = (n) => (
    <>
      <Opcoes
        campo={`fase${n}Proposta`}
        label={c('proposta')}
        valor={form[`fase${n}Proposta`]}
        opcoes={propostasDoIke(form.ike)}
        rotulo={rotuloDaProposta}
        onChange={mudar(`fase${n}Proposta`)}
        realces={realces}
      />
      {(n === 1 || form.pfs) && (
        <Opcoes
          campo={`fase${n}Dh`}
          label={c('dh')}
          valor={form[`fase${n}Dh`]}
          opcoes={GRUPOS_DH}
          onChange={mudar(`fase${n}Dh`)}
          realces={realces}
        />
      )}
      <FormField
        id={`vpn-fase${n}Keylife`}
        label={c('keylife')}
        realce={realces?.has(`fase${n}Keylife`)}
        error={erroDe(`fase${n}Keylife`)}
      >
        <Input
          id={`vpn-fase${n}Keylife`}
          value={form[`fase${n}Keylife`]}
          maxLength={6}
          onChange={(e) => onChange(`fase${n}Keylife`, e.target.value)}
          inputMode="numeric"
          autoComplete="off"
          className="h-10 font-mono"
          aria-invalid={Boolean(erroDe(`fase${n}Keylife`)) || undefined}
          aria-describedby={fieldIds(`vpn-fase${n}Keylife`, { error: erroDe(`fase${n}Keylife`) })}
        />
      </FormField>
    </>
  );

  return (
    <FormSection icon={KeyRound} title={c('titulo')} description={c('ajuda')}>
      <Collapsible open={aberta} onOpenChange={onAberta} className="grid min-w-0 gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <p className="min-w-0 flex-1 basis-60 text-sm font-medium">{resumoDaCripto(form, t)}</p>
          {criptoMudou(form) && (
            <Button type="button" variant="ghost" className="h-10" onClick={onPadrao}>
              <RotateCcw aria-hidden="true" />
              {c('padrao')}
            </Button>
          )}
          <CollapsibleTrigger asChild>
            <Button
              type="button"
              variant="outline"
              className="h-10"
              aria-label={`${c('titulo')}: ${c(aberta ? 'ocultar' : 'mostrar')}`}
            >
              {c(aberta ? 'ocultar' : 'mostrar')}
              <ChevronDown className={cn('transition-transform', aberta && 'rotate-180')} aria-hidden="true" />
            </Button>
          </CollapsibleTrigger>
        </div>

        <CollapsibleContent className="grid min-w-0 gap-6">
          <div className={cn('grid gap-4', !compacto && 'sm:grid-cols-2')}>
            <Opcoes
              campo="ike"
              label={c('ike')}
              valor={form.ike}
              opcoes={VERSOES_IKE}
              rotulo={(v) => `IKEv${v}`}
              onChange={mudar('ike')}
              realces={realces}
            />
            <Opcoes
              campo="dpd"
              label={c('dpd')}
              valor={form.dpd}
              opcoes={DPDS}
              onChange={mudar('dpd')}
              realces={realces}
            />
          </div>

          <fieldset className="min-w-0">
            <legend className="mb-3 text-sm font-semibold">{c('fase1')}</legend>
            <div className={colunas}>{fase(1)}</div>
          </fieldset>

          <fieldset className="min-w-0">
            <legend className="mb-3 text-sm font-semibold">{c('fase2')}</legend>
            <div className={colunas}>
              <div className={cn('flex items-start gap-3', !compacto && 'sm:col-span-3')}>
                <Switch
                  id="vpn-pfs"
                  checked={form.pfs}
                  onCheckedChange={mudar('pfs')}
                  aria-describedby="vpn-pfs-ajuda"
                />
                <div className="grid gap-1">
                  <Label htmlFor="vpn-pfs">{c('pfs')}</Label>
                  <p id="vpn-pfs-ajuda" className="text-xs text-muted-foreground">
                    {c('pfsAjuda')}
                  </p>
                </div>
              </div>
              {fase(2)}
            </div>
          </fieldset>

          <div className="grid gap-3">
            <span id="vpn-seletores-rotulo" className="text-sm font-semibold">
              {c('seletores')}
            </span>
            <RadioGroup
              value={form.seletores}
              onValueChange={mudar('seletores')}
              aria-labelledby="vpn-seletores-rotulo"
              className={cn('grid gap-2', !compacto && 'md:grid-cols-2')}
            >
              {SELETORES.map((s) => (
                <Label
                  key={s}
                  htmlFor={`vpn-seletores-${s}`}
                  className="flex cursor-pointer items-start gap-3 rounded-md border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
                >
                  <RadioGroupItem
                    id={`vpn-seletores-${s}`}
                    value={s}
                    className="mt-0.5"
                    aria-describedby={`vpn-seletores-${s}-ajuda`}
                  />
                  <span className="grid gap-1">
                    <span className="text-sm font-medium">{c(`seletoresOpcoes.${s}`)}</span>
                    <span id={`vpn-seletores-${s}-ajuda`} className="text-xs text-muted-foreground">
                      {c(`seletoresAjudas.${s}`)}
                    </span>
                  </span>
                </Label>
              ))}
            </RadioGroup>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </FormSection>
  );
}
