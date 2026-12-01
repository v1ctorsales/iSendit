import { useAuth } from '@/contexts/AuthContext';
import { usePageMeta } from '../seo';
import { Container } from '../components/section';
import { CtaLink } from '../components/cta';

/** 404 com a marca. Logado, oferece voltar ao app. */
export function NotFoundPage() {
  const { isAuthenticated } = useAuth();
  usePageMeta({ title: 'Página não encontrada', path: '/404', noindex: true });

  return (
    <Container className="flex min-h-[60svh] flex-col items-center justify-center gap-6 py-20 text-center">
      <p className="font-code text-sm text-brand-text">404</p>
      <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Página não encontrada</h1>
      <p className="max-w-md text-muted-foreground">O endereço pode ter mudado ou estar digitado errado.</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        {isAuthenticated ? (
          <CtaLink to="/tarefas">Voltar para as tarefas</CtaLink>
        ) : (
          <CtaLink to="/">Ir para o início</CtaLink>
        )}
        <CtaLink to="/contato" variant="secondary">
          Fale com a gente
        </CtaLink>
      </div>
    </Container>
  );
}
