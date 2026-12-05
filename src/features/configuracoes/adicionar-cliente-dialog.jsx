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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { useCriarCliente } from '@/features/clientes/mutations';
import { MAX_EMAIL, MAX_NOME_CLIENTE, emailValido } from '@/features/clientes/regras';
import { useI18n } from '@/i18n';

function Erro({ id, children }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-xs font-medium text-destructive">
      {children}
    </p>
  );
}

function Conteudo({ onClose, onCriado }) {
  const { t, idioma } = useI18n();
  const c = (chave, vars) => t(`configuracoes.clientes.${chave}`, vars);
  const base = useId();
  const nomeRef = useRef(null);
  const responsavelRef = useRef(null);
  const emailRef = useRef(null);
  const [nome, setNome] = useState('');
  const [responsavel, setResponsavel] = useState('');
  const [email, setEmail] = useState('');
  const [idiomaConvite, setIdiomaConvite] = useState(idioma === 'en' ? 'en' : 'pt-BR');
  const [erros, setErros] = useState({});
  const { mutateAsync: criar, isPending } = useCriarCliente();

  const limpar = (campo) => setErros(({ [campo]: _e, geral: _g, ...resto }) => resto);

  const enviar = async (event) => {
    event.preventDefault();
    if (isPending) return;
    const e = {};
    if (!nome.trim()) e.nome = c('informeNome');
    if (!responsavel.trim()) e.responsavel = c('informeResponsavel');
    if (!emailValido(email)) e.email = c('informeEmail');
    setErros(e);
    if (e.nome) return nomeRef.current?.focus();
    if (e.responsavel) return responsavelRef.current?.focus();
    if (e.email) return emailRef.current?.focus();
    try {
      const data = await criar({
        nome: nome.trim(),
        nomeResponsavel: responsavel.trim(),
        email: email.trim(),
        idioma: idiomaConvite,
      });
      onCriado(data);
    } catch (err) {
      // 409 (e-mail em uso) e validação do e-mail vão para o campo E-mail; o resto, para o rodapé do formulário.
      const campo = err.status === 409 || /e-?mail/i.test(err.message ?? '') ? 'email' : 'geral';
      setErros({ [campo]: err.message || c('erros.criar') });
      if (campo === 'email') emailRef.current?.focus();
    }
  };

  return (
    <form onSubmit={enviar} noValidate className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{c('adicionarTitulo')}</DialogTitle>
        <DialogDescription>{c('adicionarDescricao')}</DialogDescription>
      </DialogHeader>

      <div className="grid gap-2">
        <Label htmlFor={`${base}-nome`}>
          {c('nome')}
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        </Label>
        <Input
          ref={nomeRef}
          id={`${base}-nome`}
          value={nome}
          maxLength={MAX_NOME_CLIENTE}
          onChange={(e) => {
            setNome(e.target.value);
            limpar('nome');
          }}
          placeholder={c('nomePlaceholder')}
          autoComplete="organization"
          required
          autoFocus
          aria-invalid={Boolean(erros.nome) || undefined}
          aria-describedby={erros.nome ? `${base}-nome-erro` : undefined}
          className="h-11 sm:h-10"
        />
        <Erro id={`${base}-nome-erro`}>{erros.nome}</Erro>
      </div>

      <div className="grid gap-2">
        <Label htmlFor={`${base}-responsavel`}>
          {c('responsavel')}
          <span className="text-destructive" aria-hidden="true">
            *
          </span>
        </Label>
        <Input
          ref={responsavelRef}
          id={`${base}-responsavel`}
          value={responsavel}
          maxLength={MAX_NOME_CLIENTE}
          onChange={(e) => {
            setResponsavel(e.target.value);
            limpar('responsavel');
          }}
          placeholder={c('responsavelPlaceholder')}
          autoComplete="off"
          required
          aria-invalid={Boolean(erros.responsavel) || undefined}
          aria-describedby={erros.responsavel ? `${base}-responsavel-erro` : `${base}-responsavel-ajuda`}
          className="h-11 sm:h-10"
        />
        {erros.responsavel ? (
          <Erro id={`${base}-responsavel-erro`}>{erros.responsavel}</Erro>
        ) : (
          <p id={`${base}-responsavel-ajuda`} className="text-xs text-muted-foreground">
            {c('responsavelAjuda')}
          </p>
        )}
      </div>

      <div className="grid gap-2">
        <Label htmlFor={`${base}-email`}>
          {c('emailResponsavel')}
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
          placeholder={c('emailPlaceholder')}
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
            {c('emailAjuda')}
          </p>
        )}
      </div>

      <div className="grid gap-2">
        <Label htmlFor={`${base}-idioma`}>{c('idiomaConvite')}</Label>
        <Select value={idiomaConvite} onValueChange={setIdiomaConvite}>
          <SelectTrigger
            id={`${base}-idioma`}
            className="h-11 w-full sm:h-10"
            aria-describedby={`${base}-idioma-ajuda`}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent position="popper">
            <SelectItem value="pt-BR">{c('idiomas.ptBR')}</SelectItem>
            <SelectItem value="en">{c('idiomas.en')}</SelectItem>
          </SelectContent>
        </Select>
        <p id={`${base}-idioma-ajuda`} className="text-xs text-muted-foreground">
          {c('idiomaConviteAjuda')}
        </p>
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
          {c('enviarConvite')}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * "Adicionar cliente": nome, responsável (o proprietário da conta do cliente, 012), e-mail dele (o login) e idioma do
 * convite. Criado, fecha e chama `onCriado(resposta)`
 * (a aba mostra o toast do convite e abre o painel do cliente em Localidades).
 */
export function AdicionarClienteDialog({ open, onOpenChange, onCriado }) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-md">
        {open && <Conteudo onClose={() => onOpenChange(false)} onCriado={onCriado} />}
      </DialogContent>
    </Dialog>
  );
}
