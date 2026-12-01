import { Link } from 'react-router-dom';
import { ArrowLeft, Check, MessageCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from '@/components/ui/card';
import { cn } from '@/lib/utils';
import { PLANOS, whatsappUrl } from '@/config/planos';
import logo from '@/img/isendit.webp';

const formatarPreco = (valor) =>
    valor.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', minimumFractionDigits: 0 });

const COR_PLANO = {
    bronze: 'bg-[#cd7f32]',
    prata: 'bg-[#a8a9ad]',
    ouro: 'bg-[#d4af37]',
};

function PagePlano() {
    return (
        <div className="min-h-svh bg-gradient-to-b from-secondary/60 to-background text-foreground">
            <div className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-10">
                <header className="flex flex-wrap items-center justify-between gap-4">
                    <Link
                        to="/login"
                        className={cn(buttonVariants({ variant: 'ghost' }), 'h-10 -ml-2')}
                    >
                        <ArrowLeft aria-hidden="true" />
                        Voltar para o login
                    </Link>
                    <img src={logo} alt="iSendIt" className="h-9 w-auto dark:rounded-md dark:bg-white/90 dark:px-2 dark:py-1" />
                </header>

                <div className="mx-auto mt-10 max-w-2xl space-y-3 text-center">
                    <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Planos</h1>
                    <p className="text-muted-foreground">
                        Escolha quantas empresas remetentes vão enviar chamados para o seu time. Fale com um especialista
                        para contratar.
                    </p>
                </div>

                <ul className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3 md:items-stretch">
                    {PLANOS.map((plano) => (
                        <li key={plano.id} className="flex">
                            <Card
                                className={cn(
                                    'relative flex w-full flex-col',
                                    plano.destaque && 'border-primary shadow-lg ring-2 ring-primary md:-my-3'
                                )}
                            >
                                <CardHeader>
                                    <div className="flex items-center justify-between gap-2">
                                        <CardTitle className="flex items-center gap-2 text-lg">
                                            <span className={cn('size-3 rounded-full', COR_PLANO[plano.id])} aria-hidden="true" />
                                            {plano.nome}
                                        </CardTitle>
                                        {plano.destaque && <Badge>Mais escolhido</Badge>}
                                    </div>
                                    <CardDescription>
                                        <span className="text-3xl font-semibold text-foreground">
                                            {formatarPreco(plano.preco)}
                                        </span>
                                        <span className="text-sm text-muted-foreground">/mês</span>
                                    </CardDescription>
                                </CardHeader>
                                <CardContent className="flex-1">
                                    <ul className="space-y-3">
                                        {plano.recursos.map((recurso) => (
                                            <li key={recurso} className="flex items-start gap-2 text-sm">
                                                <Check className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
                                                <span>{recurso}</span>
                                            </li>
                                        ))}
                                    </ul>
                                </CardContent>
                                <CardFooter>
                                    <a
                                        href={whatsappUrl()}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className={cn(
                                            buttonVariants({ variant: plano.destaque ? 'default' : 'outline' }),
                                            'h-10 w-full'
                                        )}
                                    >
                                        <MessageCircle aria-hidden="true" />
                                        Converse com um especialista
                                        <span className="sr-only"> sobre o plano {plano.nome} (abre o WhatsApp em nova aba)</span>
                                    </a>
                                </CardFooter>
                            </Card>
                        </li>
                    ))}
                </ul>
            </div>
        </div>
    );
}

export default PagePlano;
