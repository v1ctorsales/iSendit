import { Briefcase, Code2, LifeBuoy, Mail } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { CONTATOS } from '@/config/contatos';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

const ICONES = { suporte: LifeBuoy, administrativo: Briefcase, desenvolvimento: Code2 };

export function AjudaPage() {
  const { t } = useI18n();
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
    </PageContainer>
  );
}
