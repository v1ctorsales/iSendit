import { Link } from 'react-router-dom';
import { Building2, ChevronRight, Handshake, Mail, MapPin, Users } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { InlineError } from '@/components/forms/form-layout';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/conta/queries';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

function Campo({ icon: Icon, label, value }) {
  const { t } = useI18n();
  return (
    <div className="grid min-w-0 gap-1">
      <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" aria-hidden="true" />
        {label}
      </dt>
      <dd className="text-sm break-words text-foreground">
        {value || <span className="text-muted-foreground">{t('app.naoInformado')}</span>}
      </dd>
    </div>
  );
}

function EmpresaCard({ title, description, icon: Icon, empresa, badge }) {
  const { t } = useI18n();
  return (
    <Card className="gap-4 py-5">
      <CardHeader className="px-4 sm:px-6">
        <CardTitle className="flex items-center gap-2 text-base">
          <Icon className="size-4 text-primary" aria-hidden="true" />
          {title}
          {badge && <Badge variant="secondary">{badge}</Badge>}
        </CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="px-4 sm:px-6">
        <dl className="grid gap-4 sm:grid-cols-2">
          <Campo icon={Building2} label={t('configuracoes.informacoes.nome')} value={empresa?.nome} />
          <Campo icon={Mail} label={t('configuracoes.informacoes.email')} value={empresa?.email} />
        </dl>
      </CardContent>
    </Card>
  );
}

function CardsSkeleton() {
  const { t } = useI18n();
  return (
    <div className="grid gap-4" aria-busy="true" aria-label={t('configuracoes.informacoes.carregando')}>
      {[0, 1].map((i) => (
        <Card key={i} className="gap-4 py-5">
          <CardHeader className="px-4 sm:px-6">
            <Skeleton className="h-5 w-40" />
          </CardHeader>
          <CardContent className="grid gap-4 px-4 sm:grid-cols-2 sm:px-6">
            <Skeleton className="h-10" />
            <Skeleton className="h-10" />
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

/** Filha: localidades que a Pai liberou para ela (do `me`). */
function LocalidadesLiberadas({ localidades, pai }) {
  const { t } = useI18n();
  return (
    <Card className="gap-4 py-5">
      <CardHeader className="px-4 sm:px-6">
        <CardTitle className="flex items-center gap-2 text-base">
          <MapPin className="size-4 text-primary" aria-hidden="true" />
          {t('configuracoes.informacoes.localidadesLiberadas')}
          <Badge variant="secondary">{localidades.length}</Badge>
        </CardTitle>
        <CardDescription>{t('configuracoes.informacoes.localidadesLiberadasDescricao')}</CardDescription>
      </CardHeader>
      <CardContent className="px-4 sm:px-6">
        {localidades.length === 0 ? (
          <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
            {pai ? t('formularios.semLocalidades', { pai }) : t('formularios.semLocalidadesSemNome')}
          </p>
        ) : (
          <ul className="flex flex-wrap gap-2">
            {localidades.map((nome) => (
              <li key={nome}>
                <Badge variant="outline" className="max-w-full py-1 text-sm font-normal break-all whitespace-normal">
                  {nome}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

export function InformacoesTab() {
  const { role } = useAuth();
  const { t } = useI18n();
  const { data, error, refetch } = useMe();

  // Sem dados ainda: erro (com "Tentar de novo") ou carregando. Com dados, uma falha numa
  // atualização em segundo plano mantém o que já estava na tela.
  if (!data) {
    if (error) return <InlineError message={error.message} onRetry={() => refetch()} />;
    return <CardsSkeleton />;
  }

  const pendentes = data.filhas.filter((f) => f.status && f.status !== 'ativo').length;

  return (
    <div className="grid gap-4">
      <EmpresaCard
        title={t('configuracoes.informacoes.minhaEmpresa')}
        icon={Building2}
        empresa={data.propria}
        badge={t(role === 'pai' ? 'app.papel.pai' : 'app.papel.filha')}
        description={t(
          role === 'pai' ? 'configuracoes.informacoes.descricaoPai' : 'configuracoes.informacoes.descricaoFilha'
        )}
      />

      {role === 'pai' ? (
        <Card className="gap-4 py-5">
          <CardHeader className="px-4 sm:px-6">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-primary" aria-hidden="true" />
              {t('configuracoes.informacoes.filhas')}
              <Badge variant="secondary">{data.filhas.length}</Badge>
            </CardTitle>
            <CardDescription>{t('configuracoes.informacoes.filhasDescricao')}</CardDescription>
          </CardHeader>
          <CardContent className="grid gap-3 px-4 sm:flex sm:items-center sm:justify-between sm:px-6">
            <p className="text-sm">
              <span className="font-medium">
                {t('configuracoes.informacoes.resumoClientes', { n: data.filhas.length })}
              </span>
              {pendentes > 0 && (
                <span className="text-muted-foreground">
                  {' '}
                  {t('configuracoes.informacoes.resumoPendentes', { n: pendentes })}
                </span>
              )}
            </p>
            <Link
              to="/configuracoes?aba=clientes"
              className={cn(buttonVariants({ variant: 'outline' }), 'h-11 justify-self-start sm:h-9')}
            >
              {t('configuracoes.informacoes.gerenciarClientes')}
              <ChevronRight aria-hidden="true" />
            </Link>
          </CardContent>
        </Card>
      ) : data.pai ? (
        <>
          <EmpresaCard
            title={t('configuracoes.informacoes.empresaPai')}
            icon={Handshake}
            empresa={data.pai}
            description={t('configuracoes.informacoes.empresaPaiDescricao')}
          />
          <LocalidadesLiberadas localidades={data.localidades} pai={data.pai.nome} />
        </>
      ) : (
        <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          {t('configuracoes.informacoes.semPai')}
        </p>
      )}
    </div>
  );
}
