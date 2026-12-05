import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, TriangleAlert } from 'lucide-react';
import { toast } from 'sonner';
import { useAuth } from '@/contexts/AuthContext';
import { useAceitarConvite, useValidarConvite } from '@/features/conta/mutations';
import { AuthLayout } from '@/components/auth/auth-layout';
import { NovaSenhaForm } from '@/components/auth/nova-senha-form';
import { Button, buttonVariants } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { DIAS_TESTE_PRO } from '@/config/planos';
import { useI18n } from '@/i18n';
import { marcarPrimeirosPassos } from '@/lib/conta';
import { cn } from '@/lib/utils';

/**
 * /convite?token=…: a pessoa convidada (proprietário de um cliente ou usuário de uma empresa, 012) cria a senha e já
 * entra. Se o convite não tem o nome dela (`precisaNome`: proprietário migrado), o formulário pede o nome antes.
 * - O token sai da barra de endereço assim que é lido (fica no state do histórico, que sobrevive ao refresh): não vai
 *   para o histórico visível, favoritos nem capturas de tela.
 * - A página usa o idioma escolhido pela administradora no convite (até a pessoa sair dela).
 * - Já logado: aviso com "Sair" (aceitar com outra conta aberta misturaria as sessões).
 * - `tipo: 'cadastro'` (013): é a confirmação do cadastro pelo site. Criar a senha confirma o e-mail e começa o teste do
 *   Pro; a pessoa entra nas Tarefas com o cartão de primeiros passos.
 */
const Convite = () => {
  const location = useLocation();
  const navigate = useNavigate();
  const { t, definirIdiomaDaEmpresa } = useI18n();
  const { isAuthenticated, entrarComSessao, logout } = useAuth();
  const c = (chave, vars) => t(`auth.convite.${chave}`, vars);

  const daUrl = new URLSearchParams(location.search).get('token');
  const token = daUrl || location.state?.token || null;
  useEffect(() => {
    if (daUrl) navigate(location.pathname, { replace: true, state: { token: daUrl } });
  }, [daUrl, location.pathname, navigate]);

  const validacao = useValidarConvite(isAuthenticated ? null : token);
  const convite = validacao.data;
  const { mutateAsync: aceitar } = useAceitarConvite();
  // Ref para o cleanup do idioma; estado para o render (sem o aviso "já está conectado" logo depois de aceitar).
  const entrou = useRef(false);
  const [aceito, setAceito] = useState(false);
  const [nome, setNome] = useState('');

  // Idioma do convite enquanto a página está aberta; ao sair sem aceitar, volta à regra do visitante.
  const idiomaConvite = convite?.valid ? convite.idioma : null;
  useEffect(() => {
    if (!idiomaConvite || isAuthenticated) return undefined;
    definirIdiomaDaEmpresa(idiomaConvite);
    return () => {
      if (!entrou.current) definirIdiomaDaEmpresa(null);
    };
  }, [idiomaConvite, isAuthenticated, definirIdiomaDaEmpresa]);

  const criar = async (senha) => {
    try {
      const data = await aceitar({ token, newPassword: senha, nome: convite?.precisaNome ? nome.trim() : undefined });
      entrou.current = true;
      setAceito(true);
      if (data.iniciouTeste) marcarPrimeirosPassos(data.usuario?.id);
      entrarComSessao(data);
      toast.success(c(data.iniciouTeste ? 'sucessoCadastro' : 'sucesso'));
      navigate(data.destinataria ? '/tarefas' : '/firewall', { replace: true, state: null });
    } catch (error) {
      toast.error(
        error.code === 'convite_invalido'
          ? c('invalidoToast')
          : error.status === 0
            ? t('comum.erros.conexao')
            : error.message || c('erroPadrao')
      );
      if (error.code === 'convite_invalido') validacao.refetch();
      throw error;
    }
  };

  let titulo = c('titulo');
  let texto = null;
  let subtitulo = c('subtitulo');
  let conteudo;

  if (isAuthenticated && !aceito) {
    titulo = c('logadoTitulo');
    conteudo = (
      <div className="space-y-6">
        <p className="text-sm text-muted-foreground">{c('logadoTexto')}</p>
        <Button type="button" className="h-10 w-full" onClick={logout}>
          <LogOut aria-hidden="true" />
          {c('sair')}
        </Button>
      </div>
    );
  } else if (token && validacao.isPending) {
    conteudo = (
      <div role="status" aria-live="polite" className="space-y-5">
        <span className="sr-only">{c('validando')}</span>
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-4 w-32" />
        <Skeleton className="h-10 w-full" />
        <Skeleton className="h-10 w-full" />
      </div>
    );
  } else if (!convite?.valid) {
    conteudo = (
      <div className="space-y-6">
        <div role="alert" className="flex items-start gap-3 rounded-md bg-destructive/10 p-4 text-sm text-destructive">
          <TriangleAlert className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-medium">{c('invalidoTitulo')}</p>
            <p className="text-foreground/80">{c('invalidoTexto')}</p>
          </div>
        </div>
        <Link to="/login" className={cn(buttonVariants(), 'h-10 w-full')}>
          {c('irLogin')}
        </Link>
      </div>
    );
  } else {
    if (convite.tipo === 'cadastro') {
      titulo = c('tituloCadastro');
      texto = c('textoCadastro', { dias: DIAS_TESTE_PRO });
      subtitulo = c('subtituloCadastro');
    } else {
      texto = c('texto', {
        quem: convite.convidadoPor || convite.administradora || 'iSendIt',
        empresa: convite.empresa || convite.nome || convite.email,
      });
    }
    conteudo = (
      <NovaSenhaForm
        idPrefix="convite"
        onSubmit={criar}
        rotuloEnviar={c('criar')}
        rotuloEnviando={c('criando')}
        focarSenha={!convite.precisaNome}
        extrasValidos={!convite.precisaNome || nome.trim().length > 0}
        antes={
          <>
            {convite.precisaNome && (
              <div className="space-y-2">
                <Label htmlFor="convite-nome">{c('seuNome')}</Label>
                <Input
                  id="convite-nome"
                  value={nome}
                  onChange={(e) => setNome(e.target.value)}
                  maxLength={100}
                  autoComplete="name"
                  autoFocus
                  required
                  aria-describedby="convite-nome-ajuda"
                  className="h-10"
                />
                <p id="convite-nome-ajuda" className="text-xs text-muted-foreground">
                  {c('seuNomeAjuda')}
                </p>
              </div>
            )}
            <div className="space-y-2">
              <Label htmlFor="convite-email">{c('email')}</Label>
              <Input
                id="convite-email"
                type="email"
                value={convite.email}
                readOnly
                autoComplete="username"
                className="h-10 bg-muted text-muted-foreground"
              />
            </div>
          </>
        }
      />
    );
  }

  return (
    <AuthLayout>
      <div className="mb-8 space-y-2 text-center lg:text-left">
        <h1 className="text-2xl font-semibold tracking-tight">{titulo}</h1>
        {texto && <p className="text-sm font-medium [overflow-wrap:anywhere]">{texto}</p>}
        {texto && <p className="text-sm text-muted-foreground">{subtitulo}</p>}
      </div>
      {conteudo}
    </AuthLayout>
  );
};

export default Convite;
