import { useId, useState } from 'react';
import { Bell, Languages, Loader2, Monitor, Moon, Save, SlidersHorizontal, Sun, UserRound } from 'lucide-react';
import { toast } from 'sonner';
import { useTheme } from '@/components/theme-provider';
import { FormSection } from '@/components/forms/form-layout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useAuth } from '@/contexts/AuthContext';
import {
  useAtualizarEmailMensagens,
  useAtualizarEmailTarefas,
  useAtualizarMeusDados,
  useAtualizarPreferencias,
} from '@/features/conta/mutations';
import { useMe } from '@/features/conta/queries';
import { MAX_NOME_USUARIO } from '@/features/usuarios/regras';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { PerfilBadge } from './usuarios-lista';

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

/** Idioma da pessoa (no servidor, vale para a tela e para os e-mails dela; 012). */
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

/** Um aviso por e-mail (Switch com texto de ajuda). */
function Aviso({ id, rotulo, ajuda, ligado, disabled, onChange }) {
  return (
    <div className="flex items-start justify-between gap-4">
      <div className="grid gap-1">
        <Label htmlFor={id}>{rotulo}</Label>
        <p id={`${id}-ajuda`} className="text-sm text-muted-foreground">
          {ajuda}
        </p>
      </div>
      {/* Área de toque de 44px no celular em volta do Switch. */}
      <span className="flex h-11 shrink-0 items-center sm:h-auto sm:pt-0.5">
        <Switch
          id={id}
          checked={ligado}
          disabled={disabled}
          onCheckedChange={onChange}
          aria-describedby={`${id}-ajuda`}
        />
      </span>
    </div>
  );
}

/** Avisos por e-mail da PESSOA (012): mensagens nos chamados (todos) e chamados novos (só na Administradora). */
function NotificacoesPreferencia() {
  const { t } = useI18n();
  const { role } = useAuth();
  const { data: me, isPending } = useMe();
  const mensagens = useAtualizarEmailMensagens();
  const tarefas = useAtualizarEmailTarefas();
  const p = (chave) => t(`configuracoes.preferencias.${chave}`);

  return (
    <div className="grid gap-4">
      <Aviso
        id="pref-email-mensagens"
        rotulo={p('emailMensagens')}
        ajuda={p(role === 'pai' ? 'emailMensagensPai' : 'emailMensagensFilha')}
        ligado={me?.emailMensagens !== false}
        disabled={isPending || !me}
        onChange={(valor) => mensagens.mutate(valor)}
      />
      {role === 'pai' && (
        <Aviso
          id="pref-email-tarefas"
          rotulo={p('emailTarefas')}
          ajuda={p('emailTarefasAjuda')}
          ligado={me?.emailTarefas !== false}
          disabled={isPending || !me}
          onChange={(valor) => tarefas.mutate(valor)}
        />
      )}
    </div>
  );
}

/** Minha conta (012): nome (editável), e-mail (só leitura) e perfil. A senha fica na aba Segurança. */
function MinhaConta() {
  const { t } = useI18n();
  const m = (chave, vars) => t(`configuracoes.minhaConta.${chave}`, vars);
  const base = useId();
  const { data: me } = useMe();
  const usuario = me?.usuario;
  const [nome, setNome] = useState(null);
  const [erro, setErro] = useState('');
  const salvar = useAtualizarMeusDados();
  const valor = nome ?? usuario?.nome ?? '';
  const mudou = nome !== null && nome.trim() !== (usuario?.nome ?? '');

  if (!usuario) return null;

  const enviar = async (event) => {
    event.preventDefault();
    if (!mudou || salvar.isPending) return;
    if (!valor.trim()) return setErro(m('informeNome'));
    try {
      const r = await salvar.mutateAsync(valor.trim());
      setNome(null);
      toast.success(r?.message || m('salvo'));
    } catch (err) {
      setErro(err.message || t('app.erros.salvarDados'));
    }
  };

  return (
    <div className="grid gap-4">
      <form onSubmit={enviar} noValidate className="grid gap-2">
        <Label htmlFor={`${base}-nome`}>{m('nome')}</Label>
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            id={`${base}-nome`}
            value={valor}
            maxLength={MAX_NOME_USUARIO}
            onChange={(e) => {
              setNome(e.target.value);
              setErro('');
            }}
            autoComplete="name"
            aria-invalid={Boolean(erro) || undefined}
            aria-describedby={`${base}-nome-ajuda`}
            className="h-11 sm:h-10 sm:max-w-72"
          />
          <Button type="submit" variant="outline" className="h-11 sm:h-10" disabled={!mudou || salvar.isPending}>
            {salvar.isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Save aria-hidden="true" />}
            {t('app.salvar')}
          </Button>
        </div>
        <p
          id={`${base}-nome-ajuda`}
          role={erro ? 'alert' : undefined}
          className={cn('text-sm', erro ? 'font-medium text-destructive' : 'text-muted-foreground')}
        >
          {erro || m('nomeAjuda')}
        </p>
      </form>

      <dl className="grid gap-4 sm:grid-cols-2">
        <div className="grid min-w-0 gap-1">
          <dt className="text-sm font-medium">{m('email')}</dt>
          <dd className="text-sm text-muted-foreground [overflow-wrap:anywhere]">{usuario.email}</dd>
        </div>
        <div className="grid gap-1">
          <dt className="text-sm font-medium">{m('perfil')}</dt>
          <dd className="flex flex-wrap items-center gap-1.5">
            <PerfilBadge perfil={usuario.perfil} />
            {usuario.dono && (
              <span className="text-xs text-muted-foreground">{t('configuracoes.usuarios.proprietario')}</span>
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/** Aba Preferências (pessoais, 012): minha conta, idioma, avisos por e-mail e tema deste navegador. */
export function PreferenciasTab() {
  const { t } = useI18n();
  return (
    <div className="grid gap-4">
      <FormSection icon={UserRound} title={t('configuracoes.minhaConta.titulo')}>
        <MinhaConta />
      </FormSection>
      <FormSection icon={Languages} title={t('configuracoes.preferencias.idioma')}>
        <IdiomaPreferencia />
      </FormSection>
      <FormSection icon={Bell} title={t('configuracoes.preferencias.avisosEmail')}>
        <NotificacoesPreferencia />
      </FormSection>
      <FormSection icon={SlidersHorizontal} title={t('configuracoes.preferencias.tema')}>
        <TemaPreferencia />
      </FormSection>
    </div>
  );
}
