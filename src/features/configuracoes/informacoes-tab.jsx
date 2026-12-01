import { useCallback, useEffect, useState } from 'react';
import { Building2, Handshake, Mail, Users } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { InlineError } from '@/components/forms/form-layout';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { postJson } from '@/lib/api';

/** POST getEmpresaInfo (mesmo body de antes: { uuid, destinataria }) normalizado para a tela. */
function useEmpresaInfo() {
  const { uuid, destinataria } = useAuth();
  const [attempt, setAttempt] = useState(0);
  // Chave da busca: enquanto o resultado guardado não é desta chave, está carregando.
  const key = uuid ? `${uuid}|${destinataria}|${attempt}` : null;
  const [result, setResult] = useState({ key: null, error: null, data: null });

  useEffect(() => {
    if (!key) return undefined;
    let cancelled = false;
    postJson('/api/getEmpresaInfo', { uuid, destinataria }, 'Erro ao buscar as informações da empresa.')
      .then((data) => {
        if (cancelled) return;
        const info = destinataria
          ? {
              propria: { nome: data.paiNome, email: data.paiEmail },
              filhas: Array.isArray(data.empresasFilhas) ? data.empresasFilhas : [],
            }
          : {
              propria: { nome: data.nome, email: data.email },
              pai: data.paiNome || data.paiEmail ? { nome: data.paiNome, email: data.paiEmail } : null,
            };
        setResult({ key, error: null, data: info });
      })
      .catch((err) => {
        if (!cancelled) setResult({ key, error: err.message, data: null });
      });
    return () => {
      cancelled = true;
    };
  }, [key, uuid, destinataria]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const current = key !== null && result.key === key;
  return {
    loading: !current,
    error: current ? result.error : null,
    data: current ? result.data : null,
    reload,
  };
}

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
  const { loading, error, data, reload } = useEmpresaInfo();

  if (loading) return <CardsSkeleton />;
  if (error) return <InlineError message={error} onRetry={reload} />;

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
