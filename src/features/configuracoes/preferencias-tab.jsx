import { Bell, Languages, Loader2, Monitor, Moon, SlidersHorizontal, Sun } from 'lucide-react';
import { useTheme } from '@/components/theme-provider';
import { FormSection } from '@/components/forms/form-layout';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAuth } from '@/contexts/AuthContext';
import { useAtualizarEmailMensagens, useAtualizarPreferencias } from '@/features/conta/mutations';
import { useMe } from '@/features/conta/queries';
import { useI18n } from '@/i18n';

// Valor do Select ('auto' = null no servidor: segue o navegador e a região).
const AUTO = 'auto';
const IDIOMAS = [
  { value: AUTO, chave: 'configuracoes.preferencias.automatico' },
  { value: 'pt-BR', chave: 'configuracoes.preferencias.portugues', lang: 'pt-BR' },
  { value: 'en', chave: 'configuracoes.preferencias.ingles', lang: 'en' },
];

const TEMAS = [
  { value: 'light', icon: Sun },
  { value: 'dark', icon: Moon },
  { value: 'system', icon: Monitor },
];

/** Idioma da empresa (no servidor, vale para todos deste login e para os e-mails). */
function IdiomaPreferencia() {
  const { t } = useI18n();
  const { idioma } = useAuth();
  const salvar = useAtualizarPreferencias();
  // Enquanto salva, o Select já mostra a escolha nova.
  const atual = salvar.isPending ? (salvar.variables ?? AUTO) : (idioma ?? AUTO);

  return (
    <div className="grid gap-2">
      <Label htmlFor="pref-idioma">{t('configuracoes.preferencias.idiomaRotulo')}</Label>
      <div className="flex items-center gap-3">
        <Select
          value={atual}
          disabled={salvar.isPending}
          onValueChange={(value) => {
            const novo = value === AUTO ? null : value;
            if (novo !== (idioma ?? null)) salvar.mutate(novo);
          }}
        >
          <SelectTrigger id="pref-idioma" className="h-10 w-full sm:w-72" aria-describedby="pref-idioma-ajuda">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            {IDIOMAS.map((op) => (
              <SelectItem key={op.value} value={op.value}>
                {/* O nome de cada idioma fica no próprio idioma (lang certo para leitor de tela). */}
                <span lang={op.lang}>{t(op.chave)}</span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {salvar.isPending && (
          <span role="status" className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            {t('configuracoes.preferencias.salvando')}
          </span>
        )}
      </div>
      <p id="pref-idioma-ajuda" className="text-sm text-muted-foreground">
        {t('configuracoes.preferencias.idiomaDescricao')}{' '}
        {atual === AUTO && t('configuracoes.preferencias.automaticoAjuda')}
      </p>
    </div>
  );
}

/** Tema: só neste navegador (ThemeProvider grava no localStorage). */
function TemaPreferencia() {
  const { t } = useI18n();
  const { theme, setTheme } = useTheme();

  return (
    <div className="grid gap-2">
      <Label id="pref-tema-label">{t('configuracoes.preferencias.temaRotulo')}</Label>
      <ToggleGroup
        type="single"
        variant="outline"
        value={theme}
        // Radix manda '' ao clicar no item já ativo: o tema nunca fica vazio.
        onValueChange={(value) => value && setTheme(value)}
        aria-labelledby="pref-tema-label"
        aria-describedby="pref-tema-ajuda"
        className="w-full sm:w-auto"
      >
        {TEMAS.map(({ value, icon: Icon }) => (
          <ToggleGroupItem key={value} value={value} className="h-10 flex-1 gap-2 px-4 sm:flex-none">
            <Icon aria-hidden="true" />
            {t(`configuracoes.preferencias.temas.${value}`)}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <p id="pref-tema-ajuda" className="text-sm text-muted-foreground">
        {t('configuracoes.preferencias.temaDescricao')}
      </p>
    </div>
  );
}

/** Avisos por e-mail de mensagens nos chamados (no servidor, vale para todos deste login). */
function NotificacoesPreferencia() {
  const { t } = useI18n();
  const { role } = useAuth();
  const { data: me, isPending } = useMe();
  const salvar = useAtualizarEmailMensagens();
  const ligado = me?.emailMensagens !== false;

  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1">
        <Label htmlFor="pref-email-mensagens">{t('configuracoes.preferencias.emailMensagens')}</Label>
        <p id="pref-email-mensagens-ajuda" className="text-sm text-muted-foreground">
          {t(
            role === 'pai'
              ? 'configuracoes.preferencias.emailMensagensPai'
              : 'configuracoes.preferencias.emailMensagensFilha'
          )}
        </p>
      </div>
      {/* Área de toque de 44px no celular em volta do Switch. */}
      <span className="flex h-11 shrink-0 items-center sm:h-auto sm:pt-0.5">
        <Switch
          id="pref-email-mensagens"
          checked={ligado}
          disabled={isPending || !me}
          onCheckedChange={(valor) => salvar.mutate(valor)}
          aria-describedby="pref-email-mensagens-ajuda"
        />
      </span>
    </div>
  );
}

/** Aba Preferências (Pai e Filha): idioma da empresa, avisos por e-mail e tema deste navegador. */
export function PreferenciasTab() {
  const { t } = useI18n();
  return (
    <div className="grid gap-4">
      <FormSection icon={Languages} title={t('configuracoes.preferencias.idioma')}>
        <IdiomaPreferencia />
      </FormSection>
      <FormSection icon={Bell} title={t('configuracoes.preferencias.notificacoes')}>
        <NotificacoesPreferencia />
      </FormSection>
      <FormSection icon={SlidersHorizontal} title={t('configuracoes.preferencias.tema')}>
        <TemaPreferencia />
      </FormSection>
    </div>
  );
}
