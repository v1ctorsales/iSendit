import { useState } from 'react';
import { Info, ShieldHalf } from 'lucide-react';
import { Combobox } from '@/components/forms/combobox';
import { FormField, FormSection } from '@/components/forms/form-layout';
import { fieldIds } from '@/components/forms/field-utils';
import { Badge } from '@/components/ui/badge';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { AvisoAmbar } from '@/features/configuracoes/aviso-ambar';
import { useI18n } from '@/i18n';
import {
  CAMPOS_PERFIL,
  CATEGORIA_GRUPO_PERFIS,
  idDoPerfil,
  INSPECOES,
  PERFIS_INICIAL,
  perfisDisponiveis,
  sslSugerido,
  trocarInspecao,
} from '@/lib/perfis';

/** Valor da opção "Nenhum" no Combobox (o cmdk não aceita valor vazio). */
const NENHUM = '__nenhum__';

/**
 * Seção opcional "Perfis de segurança" do formulário de regra (T1), depois de Serviço e desligada por padrão.
 * Perfis individuais (inspeção flow/proxy, SSL/SSH obrigatório, AV, Web Filter, DNS Filter, Application Control, IPS) ou
 * um Profile Group, cada campo restrito ao inventário da localidade. `perfis` é o estado da seção (`PERFIS_INICIAL`);
 * `situacao` vem de `situacaoDosPerfis` (ok | policy_based | reimportar | null); `erros` = { [chave]: texto }.
 */
export function PerfisSecao({ perfis, onChange, objetos, objetosLoading, situacao, action, semLocalidade, erros }) {
  const { t } = useI18n();
  const [avisoLimpos, setAvisoLimpos] = useState('');
  const p = (chave, vars) => t(`formularios.regra.perfis.${chave}`, vars);
  const disponivel = situacao === 'ok' && action === 'accept' && !semLocalidade;
  const set = (mudancas) => onChange({ ...perfis, ...mudancas });

  const ligar = (ativo) => {
    setAvisoLimpos('');
    // Ligar sugere o certificate-inspection (se existir na localidade); desligar descarta o que foi escolhido.
    onChange(ativo ? { ...perfis, ativo: true, ssl: perfis.ssl || sslSugerido(objetos) } : PERFIS_INICIAL);
  };

  const mudarInspecao = (inspecao) => {
    if (!inspecao || inspecao === perfis.inspecao) return;
    const r = trocarInspecao(perfis, inspecao, objetos);
    onChange(r.perfis);
    setAvisoLimpos(
      r.limpos.length ? p('proxyLimpos', { itens: r.limpos.map((c) => p(`campos.${c}`)).join(', ') }) : ''
    );
  };

  /** Opções do Combobox: "Nenhum" (nos opcionais) + os perfis da categoria no modo de inspeção atual. */
  const opcoes = (categoria, opcional) => [
    ...(opcional ? [{ value: NENHUM, label: p('nenhum') }] : []),
    ...perfisDisponiveis(objetos, categoria, perfis.inspecao).map((o) => ({
      value: o.nome,
      label: o.nome,
      badge:
        o.info === 'proxy' ? (
          <Badge variant="outline" className="text-[10px] uppercase">
            proxy
          </Badge>
        ) : undefined,
    })),
  ];

  const campoDePerfil = ({ chave, categoria, opcional = true, rotulo = p(`campos.${chave}`) }) => {
    const id = idDoPerfil(chave);
    const erro = erros[chave];
    return (
      <FormField key={chave} id={id} label={rotulo} required={!opcional} error={erro}>
        <Combobox
          id={id}
          value={perfis[chave] || (opcional ? NENHUM : '')}
          onChange={(v) => set({ [chave]: v === NENHUM ? '' : v })}
          options={opcoes(categoria, opcional)}
          placeholder={p('escolha')}
          emptyText={p('nenhumNoInventario')}
          loading={objetosLoading}
          invalid={Boolean(erro)}
          aria-describedby={fieldIds(id, { error: erro })}
        />
      </FormField>
    );
  };

  let aviso = null;
  if (!semLocalidade && action !== 'accept') aviso = <SoPermitir texto={p('soPermitir')} />;
  else if (situacao === 'policy_based') aviso = <AvisoAmbar>{p('policyBased')}</AvisoAmbar>;
  else if (situacao === 'reimportar') aviso = <AvisoAmbar>{p('reimportar')}</AvisoAmbar>;

  return (
    <FormSection icon={ShieldHalf} title={p('titulo')} description={p('descricao')}>
      {aviso}
      {/* Com Negar ou fora do profile-based a seção fica fechada (e o payload sai sem perfis). */}
      {!aviso && (
        <div className="flex min-h-10 items-center gap-3">
          <Switch
            id="regra-perfis"
            checked={perfis.ativo}
            disabled={!disponivel}
            onCheckedChange={ligar}
            aria-describedby="regra-perfis-ajuda"
          />
          <div className="grid gap-1">
            <Label htmlFor="regra-perfis">{p('usar')}</Label>
            <p id="regra-perfis-ajuda" className="text-xs text-muted-foreground">
              {p('usarAjuda')}
            </p>
          </div>
        </div>
      )}

      {!aviso && perfis.ativo && disponivel && (
        <div id="regra-perfis-conteudo" className="grid gap-4">
          <div className="grid gap-2">
            <Label id="regra-perfis-tipo-label">{p('tipo')}</Label>
            <ToggleGroup
              type="single"
              variant="outline"
              aria-labelledby="regra-perfis-tipo-label"
              value={perfis.tipo}
              onValueChange={(tipo) => tipo && set({ tipo })}
              className="w-full sm:w-auto"
            >
              <ToggleGroupItem value="individual" className="h-10 flex-1 px-4">
                {p('individuais')}
              </ToggleGroupItem>
              <ToggleGroupItem value="grupo" className="h-10 flex-1 px-4">
                {p('grupo')}
              </ToggleGroupItem>
            </ToggleGroup>
          </div>

          {perfis.tipo === 'grupo' ? (
            <div className="grid gap-4 sm:grid-cols-2">
              {campoDePerfil({ chave: 'grupo', categoria: CATEGORIA_GRUPO_PERFIS, opcional: false })}
              <p className="self-end text-xs text-muted-foreground sm:pb-3">{p('grupoAjuda')}</p>
            </div>
          ) : (
            <>
              <div className="grid gap-2">
                <Label id="regra-perfis-inspecao-label">{p('inspecao')}</Label>
                <ToggleGroup
                  type="single"
                  variant="outline"
                  aria-labelledby="regra-perfis-inspecao-label"
                  aria-describedby="regra-perfis-inspecao-ajuda"
                  value={perfis.inspecao}
                  onValueChange={mudarInspecao}
                  className="w-full sm:w-auto"
                >
                  {INSPECOES.map((inspecao) => (
                    <ToggleGroupItem key={inspecao} value={inspecao} className="h-10 flex-1 px-4 font-mono">
                      {inspecao}
                    </ToggleGroupItem>
                  ))}
                </ToggleGroup>
                <p id="regra-perfis-inspecao-ajuda" className="text-xs text-muted-foreground">
                  {p('inspecaoAjuda')}
                </p>
                {avisoLimpos && (
                  <p role="status" className="text-xs font-medium text-amber-700 dark:text-amber-400">
                    {avisoLimpos}
                  </p>
                )}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {CAMPOS_PERFIL.map(({ chave, categoria }) =>
                  campoDePerfil({ chave, categoria, opcional: chave !== 'ssl' })
                )}
              </div>
              {erros.alemDoSsl && (
                <p role="alert" className="text-xs font-medium text-destructive">
                  {erros.alemDoSsl}
                </p>
              )}
            </>
          )}
        </div>
      )}
    </FormSection>
  );
}

function SoPermitir({ texto }) {
  return (
    <p className="flex items-start gap-2 text-sm text-muted-foreground">
      <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      {texto}
    </p>
  );
}
