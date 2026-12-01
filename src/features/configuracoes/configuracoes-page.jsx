import { useSearchParams } from 'react-router-dom';
import { FileUp, Info, MapPin, Network } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { InformacoesTab } from './informacoes-tab';
import { LocalidadesTab } from './localidades-tab';
import { InterfacesTab } from './interfaces-tab';
import { ImportarTab } from './importar-tab';

/** Abas. `roles` = quem vê (sem `roles` = todos). */
const ABAS = [
  { value: 'informacoes', label: 'Informações', icon: Info, Component: InformacoesTab },
  { value: 'localidades', label: 'Localidades', icon: MapPin, Component: LocalidadesTab, roles: ['pai'] },
  { value: 'interfaces', label: 'Interfaces', icon: Network, Component: InterfacesTab, roles: ['pai'] },
  { value: 'importar', label: 'Importar', icon: FileUp, Component: ImportarTab, roles: ['pai'] },
];

export function ConfiguracoesPage() {
  const { role } = useAuth();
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
        title="Configurações"
        description={
          role === 'pai'
            ? 'Dados da empresa, localidades, interfaces e importação do config do FortiGate.'
            : 'Dados da sua empresa e da empresa Pai.'
        }
      />

      <Tabs value={ativa} onValueChange={setAba} className="gap-4">
        {abas.length > 1 && (
          <>
            {/* Celular: Select */}
            <div className="grid gap-2 md:hidden">
              <Label htmlFor="cfg-aba" className="sr-only">
                Seção
              </Label>
              <Select value={ativa} onValueChange={setAba}>
                <SelectTrigger id="cfg-aba" className="h-10 w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent position="popper">
                  {abas.map(({ value, label, icon: Icon }) => (
                    <SelectItem key={value} value={value}>
                      <Icon aria-hidden="true" />
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {/* md+: Tabs */}
            <TabsList className="hidden md:inline-flex">
              {abas.map(({ value, label, icon: Icon }) => (
                <TabsTrigger key={value} value={value} className="px-3">
                  <Icon aria-hidden="true" />
                  {label}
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
