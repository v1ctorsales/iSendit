import { Briefcase, Code2, LifeBuoy, LockKeyhole, Mail, Sparkles } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { CONTATOS } from '@/config/contatos';
import { useAuth } from '@/contexts/AuthContext';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

const ICONES = { suporte: LifeBuoy, administrativo: Briefcase, desenvolvimento: Code2 };

export function AjudaPage() {
  const { t } = useI18n();
  const { role } = useAuth();
  // Nome do canal traduzido quando existe (Suporte); nomes de pessoas ficam como estão.
  const textoOu = (chave, padrao) => {
    const texto = t(chave);
    return texto === chave ? padrao : texto;
  };
  return (
    <PageContainer size="lg">
      <PageHeader title={t('ajuda.titulo')} description={t('ajuda.descricao')} />

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CONTATOS.map(({ chave, area, nome, email, descricao }) => {
          const Icon = ICONES[chave] ?? Mail;
          return (
            <li key={email} className="flex">
              <Card className="w-full gap-4 py-5">
                <CardHeader className="px-5">
                  <div className="mb-1 flex size-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base">{textoOu(`ajuda.areas.${chave}.area`, area)}</CardTitle>
                  <CardDescription>{textoOu(`ajuda.areas.${chave}.descricao`, descricao)}</CardDescription>
                </CardHeader>
                <CardContent className="px-5 text-sm">
                  <p className="font-medium">{textoOu(`ajuda.areas.${chave}.nome`, nome)}</p>
                  <p className="break-all text-muted-foreground">{email}</p>
                </CardContent>
                <CardFooter className="mt-auto px-5">
                  <a href={`mailto:${email}`} className={cn(buttonVariants({ variant: 'outline' }), 'h-10 w-full')}>
                    <Mail aria-hidden="true" />
                    {t('ajuda.enviarEmail')}
                  </a>
                </CardFooter>
              </Card>
            </li>
          );
        })}
      </ul>

      {/* T2: quem pede a VPN, quem informa a chave e quando. */}
      {role === 'filha' && (
        <Card className="mt-6 gap-4 py-5">
          <CardHeader className="px-5">
            <CardTitle className="flex items-center gap-2 text-base">
              <Sparkles className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              <h2>{t('ajuda.ia.titulo')}</h2>
            </CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 px-5 text-sm">
            <ol className="m-0 max-w-prose list-decimal space-y-2 pl-5">
              {t('ajuda.ia.passos').map((passo) => (
                <li key={passo}>{passo}</li>
              ))}
            </ol>
            <p className="max-w-prose font-medium">{t('ajuda.ia.nota')}</p>
          </CardContent>
        </Card>
      )}
      <Card className="mt-6 gap-4 py-5">
        <CardHeader className="px-5">
          <CardTitle className="flex items-center gap-2 text-base">
            <LockKeyhole className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            <h2>{t('ajuda.vpn.titulo')}</h2>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 px-5 text-sm">
          <ol className="m-0 max-w-prose list-decimal space-y-2 pl-5">
            {t('ajuda.vpn.passos').map((passo) => (
              <li key={passo}>{passo}</li>
            ))}
          </ol>
          <p className="max-w-prose font-medium">{t('ajuda.vpn.nota')}</p>
        </CardContent>
      </Card>
    </PageContainer>
  );
}
