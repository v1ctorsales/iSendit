import { useSearchParams } from 'react-router-dom';
import { FileUp, Info, MapPin, Network, SlidersHorizontal } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useI18n } from '@/i18n';
import { InformacoesTab } from './informacoes-tab';
import { PreferenciasTab } from './preferencias-tab';
import { LocalidadesTab } from './localidades-tab';
import { InterfacesTab } from './interfaces-tab';
import { ImportarTab } from './importar-tab';

/** Abas (rótulo em configuracoes.abas.<value>). `roles` = quem vê (sem `roles` = todos). */
const ABAS = [
  { value: 'informacoes', icon: Info, Component: InformacoesTab },
  { value: 'preferencias', icon: SlidersHorizontal, Component: PreferenciasTab },
  { value: 'localidades', icon: MapPin, Component: LocalidadesTab, roles: ['pai'] },
  { value: 'interfaces', icon: Network, Component: InterfacesTab, roles: ['pai'] },
  { value: 'importar', icon: FileUp, Component: ImportarTab, roles: ['pai'] },
];

export function ConfiguracoesPage() {
  const { role } = useAuth();
  const { t } = useI18n();
  const [params, setParams] = useSearchParams();
  const abas = ABAS.filter((a) => !a.roles || a.roles.includes(role));

  // Aba na URL (?aba=) para o refresh manter. Aba desconhecida ou sem permissão → Informações.
  const pedida = params.get('aba');
  const ativa = abas.some((a) => a.value === pedida) ? pedida : abas[0].value;

  const setAba = (value) =>
    // Trocar de aba descarta os filtros da aba anterior (ex.: ?localidade= de Interfaces).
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
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {abas.map(({ value, icon: Icon }) => (
                    <SelectItem key={value} value={value}>
                      <Icon aria-hidden="true" />
                      {t(`configuracoes.abas.${value}`)}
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
                </TabsTrigger>
              ))}
            </TabsList>
          </>
        )}

        {abas.map(({ value, Component }) => (
          <TabsContent key={value} value={value}>
            <Component />
          </TabsContent>
        ))}
      </Tabs>
    </PageContainer>
  );
}
