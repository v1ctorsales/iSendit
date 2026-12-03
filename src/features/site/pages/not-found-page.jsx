import { useAuth } from '@/contexts/AuthContext';
import { adicionarTextos, useI18n } from '@/i18n';
import { TEXTOS_NAO_ENCONTRADA } from '@/i18n/dicionarios/pt-BR/paginas';
import { usePageMeta } from '../seo';
import { Container } from '../components/section';
import { CtaLink } from '../components/cta';

adicionarTextos('pt-BR', TEXTOS_NAO_ENCONTRADA);

/** 404 com a marca. Logado, oferece voltar ao app. */
export function NotFoundPage() {
  const { isAuthenticated } = useAuth();
  const { t } = useI18n();
  const n = (chave) => t(`site.naoEncontrada.${chave}`);
  usePageMeta({ title: n('titulo'), path: '/404', noindex: true });

  return (
    <Container className="flex min-h-[60svh] flex-col items-center justify-center gap-6 py-20 text-center">
      <p className="font-code text-sm text-brand-text">404</p>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{n('titulo')}</h1>
      <p className="max-w-md text-muted-foreground">{n('texto')}</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        {isAuthenticated ? (
          <CtaLink to="/tarefas">{n('voltarTarefas')}</CtaLink>
        ) : (
          <CtaLink to="/">{n('irInicio')}</CtaLink>
        )}
        <CtaLink to="/contato" variant="secondary">
          {t('comum.cta.faleConosco')}
        </CtaLink>
      </div>
    </Container>
  );
}
