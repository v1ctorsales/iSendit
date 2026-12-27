import { useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Info, ShieldCheck, SlidersHorizontal, UserCog, Users } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { PontoPendente } from '@/components/layout/ponto-pendente';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useMe } from '@/features/conta/queries';
import { useLocalidades } from '@/features/rede/hooks';
import { useI18n } from '@/i18n';
import { precisaAtivarMfa } from '@/lib/mfa';
import { InformacoesTab } from './informacoes-tab';
import { PreferenciasTab } from './preferencias-tab';
import { SegurancaTab } from './seguranca-tab';
import { ClientesTab } from './clientes-tab';
import { UsuariosLista } from './usuarios-lista';
import { ehLinkAntigo, traduzirLinkAntigo } from './links-antigos';

/** Os usuários da própria empresa (Administradora ou cliente). */
const UsuariosTab = () => <UsuariosLista />;

/**
 * Abas (rótulo em configuracoes.abas.<value>). `roles` = papéis da empresa que veem e `admin` = só o perfil Admin
 * (migration 012; sem as chaves = todos). O Analista vê Informações, Preferências e Segurança.
 */
const ABAS = [
  { value: 'informacoes', icon: Info, Component: InformacoesTab },
  { value: 'preferencias', icon: SlidersHorizontal, Component: PreferenciasTab },
  { value: 'seguranca', icon: ShieldCheck, Component: SegurancaTab },
  { value: 'usuarios', icon: UserCog, Component: UsuariosTab, admin: true },
  // As localidades são configuradas dentro da aba Clientes (painel do cliente → Configurar).
  { value: 'clientes', icon: Users, Component: ClientesTab, roles: ['pai'], admin: true },
];

const EMPTY = [];

/**
 * Link antigo (?aba=localidades|interfaces|importar, ver links-antigos.js): espera a lista de localidades e a de
 * clientes e troca a URL (replace) pela da aba Clientes. Enquanto isso, o skeleton da aba Clientes.
 */
function RedirecionarLinkAntigo() {
  const [params, setParams] = useSearchParams();
  const localidades = useLocalidades();
  const me = useMe();
  const pronto = !localidades.loading && (me.data || me.isError);
  const filhas = me.data?.filhas ?? EMPTY;

  useEffect(() => {
    if (!pronto) return;
    const novo = traduzirLinkAntigo(
      {
        aba: params.get('aba'),
        localidade: params.get('localidade'),
        secao: params.get('secao'),
        filha: params.get('filha'),
      },
      { localidades: localidades.error ? EMPTY : localidades.data, clientes: filhas.map((f) => f.uuid) }
    );
    if (novo) setParams(novo, { replace: true });
  }, [pronto, params, setParams, localidades.data, localidades.error, filhas]);

  return (
    <Card className="gap-4 py-5" aria-busy="true">
      <CardHeader className="px-4 sm:px-6">
        <Skeleton className="h-5 w-32" />
        <Skeleton className="h-4 w-72 max-w-full" />
      </CardHeader>
      <CardContent className="grid gap-3 px-4 sm:px-6">
        {[0, 1, 2].map((i) => (
          <Skeleton key={i} className="h-16 w-full" />
        ))}
      </CardContent>
    </Card>
  );
}

export function ConfiguracoesPage() {
  const { role, isAdmin } = useAuth();
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const mfaPendente = precisaAtivarMfa(useMe().data);
  const abas = ABAS.filter((a) => (!a.roles || a.roles.includes(role)) && (!a.admin || isAdmin));

  // Aba na URL (?aba=) para o refresh manter. Aba desconhecida ou sem permissão → Informações.
  // Link antigo da Administradora: aba Clientes (com skeleton) até o redirecionamento.
  const pedida = params.get('aba');
  const linkAntigo = role === 'pai' && isAdmin && ehLinkAntigo(pedida);
  const ativa = linkAntigo ? 'clientes' : abas.some((a) => a.value === pedida) ? pedida : abas[0].value;

  const IconeDaAtiva = abas.find((a) => a.value === ativa).icon;

  const setAba = (value) =>
    // Trocar de aba descarta os filtros e o painel da aba anterior (?filha=, ?busca=, ?status=, ?localidade=, ?cliente=).
    setParams(value === abas[0].value ? {} : { aba: value }, { replace: true });

  return (
    <PageContainer size="md">
      <PageHeader
        title={t('configuracoes.titulo')}
        description={t(role === 'pai' ? 'configuracoes.descricaoPai' : 'configuracoes.descricaoFilha')}
      />

      <Tabs value={ativa} onValueChange={setAba} className="gap-4">
        {abas.length > 1 && (
          <>
            {/* Celular: Select */}
            <div className="grid gap-2 md:hidden">
              <Label htmlFor="cfg-aba" className="sr-only">
                {t('configuracoes.secao')}
              </Label>
              <Select value={ativa} onValueChange={setAba}>
                <SelectTrigger id="cfg-aba" className="h-10 w-full">
                  {/* A bolinha aparece com o Select fechado, qualquer que seja a aba aberta. */}
                  <SelectValue>
                    <IconeDaAtiva aria-hidden="true" />
                    {t(`configuracoes.abas.${ativa}`)}
                    {mfaPendente && <PontoPendente />}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent position="popper">
                  {abas.map(({ value, icon: Icon }) => (
                    <SelectItem key={value} value={value}>
                      <Icon aria-hidden="true" />
                      {t(`configuracoes.abas.${value}`)}
                      {mfaPendente && value === 'seguranca' && <PontoPendente />}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* md+: Tabs */}
            <TabsList className="hidden md:inline-flex">
              {abas.map(({ value, icon: Icon }) => (
                <TabsTrigger key={value} value={value} className="px-3">
                  <Icon aria-hidden="true" />
                  {t(`configuracoes.abas.${value}`)}
                  {mfaPendente && value === 'seguranca' && <PontoPendente />}
                </TabsTrigger>
              ))}
            </TabsList>
          </>
        )}

        {abas.map(({ value, Component }) => (
          <TabsContent key={value} value={value}>
            {linkAntigo && value === 'clientes' ? <RedirecionarLinkAntigo /> : <Component />}
          </TabsContent>
        ))}
      </Tabs>
    </PageContainer>
  );
}
