import { Building2, Handshake, Mail, Users } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { InlineError } from '@/components/forms/form-layout';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { useMe } from '@/features/conta/queries';

function Campo({ icon: Icon, label, value }) {
  return (
    <div className="grid min-w-0 gap-1">
      <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
        <Icon className="size-3.5" aria-hidden="true" />
        {label}
      </dt>
      <dd className="text-sm break-words text-foreground">
        {value || <span className="text-muted-foreground">Não informado</span>}
      </dd>
    </div>
  );
}

function EmpresaCard({ title, description, icon: Icon, empresa, badge }) {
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
          <Campo icon={Building2} label="Nome" value={empresa?.nome} />
          <Campo icon={Mail} label="E-mail" value={empresa?.email} />
        </dl>
      </CardContent>
    </Card>
  );
}

function CardsSkeleton() {
  return (
    <div className="grid gap-4" aria-busy="true" aria-label="Carregando informações">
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

export function InformacoesTab() {
  const { role } = useAuth();
  const { data, error, refetch } = useMe();

  // Sem dados ainda: erro (com "Tentar de novo") ou carregando. Com dados, uma falha numa
  // atualização em segundo plano mantém o que já estava na tela.
  if (!data) {
    if (error) return <InlineError message={error.message} onRetry={() => refetch()} />;
    return <CardsSkeleton />;
  }

  return (
    <div className="grid gap-4">
      <EmpresaCard
        title="Minha empresa"
        icon={Building2}
        empresa={data.propria}
        badge={role === 'pai' ? 'Pai' : 'Filha'}
        description={
          role === 'pai' ? 'Recebe as tarefas e administra o firewall.' : 'Envia regras e objetos para a empresa Pai.'
        }
      />

      {role === 'pai' ? (
        <Card className="gap-4 py-5">
          <CardHeader className="px-4 sm:px-6">
            <CardTitle className="flex items-center gap-2 text-base">
              <Users className="size-4 text-primary" aria-hidden="true" />
              Empresas filhas
              <Badge variant="secondary">{data.filhas.length}</Badge>
            </CardTitle>
            <CardDescription>Empresas que enviam tarefas para você.</CardDescription>
          </CardHeader>
          <CardContent className="px-4 sm:px-6">
            {data.filhas.length === 0 ? (
              <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
                Nenhuma empresa filha vinculada.
              </p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {data.filhas.map((filha, i) => (
                  <li key={`${filha.email}-${i}`} className="min-w-0 rounded-lg border bg-muted/40 px-3 py-2.5">
                    <p className="truncate text-sm font-medium">{filha.nome || 'Sem nome'}</p>
                    {filha.email ? (
                      <a
                        href={`mailto:${filha.email}`}
                        className="block truncate text-xs text-muted-foreground underline-offset-4 hover:text-primary hover:underline"
                      >
                        {filha.email}
                      </a>
                    ) : (
                      <p className="text-xs text-muted-foreground">E-mail não informado</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </CardContent>
        </Card>
      ) : data.pai ? (
        <EmpresaCard
          title="Empresa Pai"
          icon={Handshake}
          empresa={data.pai}
          description="Recebe suas tarefas e aplica no firewall."
        />
      ) : (
        <p className="rounded-lg border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          Nenhuma empresa Pai vinculada.
        </p>
      )}
    </div>
  );
}
