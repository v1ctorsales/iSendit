import { useId, useRef, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { MAX_EMAIL, emailValido } from '@/features/clientes/regras';
import { useCriarUsuario } from '@/features/usuarios/mutations';
import { MAX_NOME_USUARIO, PERFIS } from '@/features/usuarios/regras';
import { useI18n } from '@/i18n';

function Erro({ id, children }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-xs font-medium text-destructive">
      {children}
    </p>
  );
}

function Conteudo({ clienteUuid, onClose, onCriado }) {
  const { t, idioma } = useI18n();
  const u = (chave, vars) => t(`configuracoes.usuarios.${chave}`, vars);
  const base = useId();
  const nomeRef = useRef(null);
  const emailRef = useRef(null);
  const [nome, setNome] = useState('');
  const [email, setEmail] = useState('');
  const [perfil, setPerfil] = useState('analista');
  const [idiomaConvite, setIdiomaConvite] = useState(idioma === 'en' ? 'en' : 'pt-BR');
  const [erros, setErros] = useState({});
  const { mutateAsync: criar, isPending } = useCriarUsuario(clienteUuid);

  const limpar = (campo) => setErros(({ [campo]: _e, geral: _g, ...resto }) => resto);

  const enviar = async (event) => {
    event.preventDefault();
    if (isPending) return;
    const e = {};
    if (!nome.trim()) e.nome = u('informeNome');
    if (!emailValido(email)) e.email = t('configuracoes.clientes.informeEmail');
    setErros(e);
    if (e.nome) return nomeRef.current?.focus();
    if (e.email) return emailRef.current?.focus();
    try {
      const data = await criar({ nome: nome.trim(), email: email.trim(), perfil, idioma: idiomaConvite });
      onCriado(data);
    } catch (err) {
      // 409 (e-mail em uso) e validação do e-mail vão para o campo E-mail; o limite de usuários (422) e o resto, para o
      // rodapé do formulário.
      const campo =
        err.status === 409 || (err.code === 'validacao' && /e-?mail/i.test(err.message ?? '')) ? 'email' : 'geral';
      setErros({ [campo]: err.message || u('erros.criar') });
      if (campo === 'email') emailRef.current?.focus();
    }
  };

  return (
    <form onSubmit={enviar} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{u('adicionarTitulo')}</DialogTitle>
        <DialogDescription>{u('adicionarDescricao')}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <Label htmlFor={`${base}-nome`}>
          {u('nome')}
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        </Label>
        <Input
          ref={nomeRef}
          id={`${base}-nome`}
          value={nome}
          maxLength={MAX_NOME_USUARIO}
          onChange={(e) => {
            setNome(e.target.value);
            limpar('nome');
          }}
          placeholder={u('nomePlaceholder')}
          autoComplete="off"
          required
          autoFocus
          aria-invalid={Boolean(erros.nome) || undefined}
          aria-describedby={erros.nome ? `${base}-nome-erro` : undefined}
          className="h-11 sm:h-10"
        />
        <Erro id={`${base}-nome-erro`}>{erros.nome}</Erro>
      </div>

      <div className="grid gap-2">
        <Label htmlFor={`${base}-email`}>
          {u('email')}
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        </Label>
        <Input
          ref={emailRef}
          id={`${base}-email`}
          type="email"
          inputMode="email"
          value={email}
          maxLength={MAX_EMAIL}
          onChange={(e) => {
            setEmail(e.target.value);
            limpar('email');
          }}
          placeholder={u('emailPlaceholder')}
          autoComplete="off"
          spellCheck={false}
          required
          aria-invalid={Boolean(erros.email) || undefined}
          aria-describedby={erros.email ? `${base}-email-erro` : `${base}-email-ajuda`}
          className="h-11 sm:h-10"
        />
        {erros.email ? (
          <Erro id={`${base}-email-erro`}>{erros.email}</Erro>
        ) : (
          <p id={`${base}-email-ajuda`} className="text-xs text-muted-foreground">
            {u('emailAjuda')}
          </p>
        )}
      </div>

      <fieldset className="grid gap-2">
        <legend id={`${base}-perfil`} className="mb-2 text-sm leading-none font-medium">
          {u('perfil')}
        </legend>
        <RadioGroup value={perfil} onValueChange={setPerfil} aria-labelledby={`${base}-perfil`} className="gap-2">
          {PERFIS.map((p) => (
            <Label
              key={p}
              htmlFor={`${base}-perfil-${p}`}
              className="flex cursor-pointer items-start gap-3 rounded-md border p-3 font-normal has-[[data-state=checked]]:border-primary has-[[data-state=checked]]:bg-primary/5"
            >
              <RadioGroupItem
                id={`${base}-perfil-${p}`}
                value={p}
                className="mt-0.5"
                aria-describedby={`${base}-perfil-${p}-ajuda`}
              />
              <span className="grid gap-1">
                <span className="text-sm font-medium">{t(`configuracoes.usuarios.perfis.${p}`)}</span>
                <span id={`${base}-perfil-${p}-ajuda`} className="text-xs text-muted-foreground">
                  {t(`configuracoes.usuarios.perfisAjuda.${p}`)}
                </span>
              </span>
            </Label>
          ))}
        </RadioGroup>
      </fieldset>

      <div className="grid gap-2">
        <Label htmlFor={`${base}-idioma`}>{t('configuracoes.clientes.idiomaConvite')}</Label>
        <Select value={idiomaConvite} onValueChange={setIdiomaConvite}>
          <SelectTrigger id={`${base}-idioma`} className="h-11 w-full sm:h-10">
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="pt-BR">{t('configuracoes.clientes.idiomas.ptBR')}</SelectItem>
            <SelectItem value="en">{t('configuracoes.clientes.idiomas.en')}</SelectItem>
          </SelectContent>
        </Select>
      </div>

      {erros.geral && (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
        >
          {erros.geral}
        </p>
      )}

      <DialogFooter>
        <Button type="button" variant="outline" className="h-11 sm:h-10" onClick={onClose} disabled={isPending}>
          {t('app.cancelar')}
        </Button>
        <Button type="submit" className="h-11 sm:h-10" disabled={isPending}>
          {isPending ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Send aria-hidden="true" />}
          {t('configuracoes.clientes.enviarConvite')}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * "Adicionar usuário": nome, e-mail (o login), perfil (Analista por padrão) e idioma do convite. `clienteUuid` = usuário
 * de um cliente (Administradora). Criado, fecha e chama `onCriado(resposta)`.
 */
export function AdicionarUsuarioDialog({ clienteUuid, open, onOpenChange, onCriado }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        {open && <Conteudo clienteUuid={clienteUuid} onClose={() => onOpenChange(false)} onCriado={onCriado} />}
      </DialogContent>
    </Dialog>
  );
}
