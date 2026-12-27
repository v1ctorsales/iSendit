import { useState } from 'react';
import { ListRestart, ShieldCheck, ShieldOff } from 'lucide-react';
import { FormSection } from '@/components/forms/form-layout';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/conta/queries';
import { useI18n } from '@/i18n';
import { AvisoAmbar } from './aviso-ambar';
import { MfaAtivarDialog } from './mfa-ativar-dialog';
import { MfaSenhaCodigoDialog } from './mfa-senha-codigo-dialog';

/** Com este tanto de códigos de recuperação ou menos, o aviso fica âmbar. */
const POUCOS_CODIGOS = 2;

function Ligada({ mfa, onAcao }) {
  const { t, formatarData } = useI18n();
  const f = (chave, vars) => t(`configuracoes.seguranca.mfa.${chave}`, vars);
  const restam = f('codigosRestantes', { n: mfa.codigosRestantes });
  return (
    <>
      <Badge
        variant="outline"
        className="border-emerald-600/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
      >
        <ShieldCheck aria-hidden="true" />
        {f('ativaDesde', { data: formatarData(mfa.ativadaEm, { dateStyle: 'long' }) })}
      </Badge>
      {mfa.codigosRestantes <= POUCOS_CODIGOS ? (
        <AvisoAmbar>{restam}</AvisoAmbar>
      ) : (
        <p className="text-sm text-muted-foreground">{restam}</p>
      )}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={() => onAcao('codigos')}>
          <ListRestart aria-hidden="true" />
          {f('gerarCodigos')}
        </Button>
        <Button
          type="button"
          variant="outline"
          className="h-11 text-destructive hover:text-destructive sm:h-10"
          onClick={() => onAcao('desativar')}
        >
          <ShieldOff aria-hidden="true" />
          {f('desativar')}
        </Button>
      </div>
    </>
  );
}

/** Verificação em duas etapas da própria pessoa (022), no topo da aba Segurança. */
export function MfaSecao() {
  const { t } = useI18n();
  const f = (chave) => t(`configuracoes.seguranca.mfa.${chave}`);
  const { data: me, isPending } = useMe();
  const [ativando, setAtivando] = useState(false);
  const [acao, setAcao] = useState(null);
  const mfa = me?.usuario?.mfa;
  if (!mfa && !isPending) return null;

  return (
    <FormSection icon={ShieldCheck} title={f('titulo')} description={f('descricao')}>
      {!mfa ? (
        <Skeleton className="h-11 w-full" />
      ) : mfa.ativa ? (
        <Ligada mfa={mfa} onAcao={setAcao} />
      ) : (
        <AvisoAmbar
          acao={
            <Button type="button" className="h-11 shrink-0 sm:h-9" onClick={() => setAtivando(true)}>
              {f('ativar')}
            </Button>
          }
        >
          {f('proteja')}
        </AvisoAmbar>
      )}
      {/* Fora das duas versões: a seção vira "ligada" com o diálogo ainda mostrando os códigos. */}
      <MfaAtivarDialog open={ativando} onOpenChange={setAtivando} />
      <MfaSenhaCodigoDialog acao={acao} onFechar={() => setAcao(null)} />
    </FormSection>
  );
}
