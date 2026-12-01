import { Briefcase, Code2, LifeBuoy, Mail } from 'lucide-react';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { CONTATOS } from '@/config/contatos';
import { cn } from '@/lib/utils';

const ICONES = { Suporte: LifeBuoy, Administrativo: Briefcase, Desenvolvimento: Code2 };

export function AjudaPage() {
  return (
    <PageContainer size="lg">
      <PageHeader title="Ajuda" description="Fale com a equipe do iSendIt." />

      <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {CONTATOS.map(({ area, nome, email, descricao }) => {
          const Icon = ICONES[area] ?? Mail;
          return (
            <li key={email} className="flex">
              <Card className="w-full gap-4 py-5">
                <CardHeader className="px-5">
                  <div className="mb-1 flex size-10 items-center justify-center rounded-lg bg-secondary text-secondary-foreground">
                    <Icon className="size-5" aria-hidden="true" />
                  </div>
                  <CardTitle className="text-base">{area}</CardTitle>
                  <CardDescription>{descricao}</CardDescription>
                </CardHeader>
                <CardContent className="px-5 text-sm">
                  <p className="font-medium">{nome}</p>
                  <p className="break-all text-muted-foreground">{email}</p>
                </CardContent>
                <CardFooter className="mt-auto px-5">
                  <a href={`mailto:${email}`} className={cn(buttonVariants({ variant: 'outline' }), 'h-10 w-full')}>
                    <Mail aria-hidden="true" />
                    Enviar e-mail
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
