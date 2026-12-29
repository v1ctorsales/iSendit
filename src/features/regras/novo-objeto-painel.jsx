import { useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { focusField } from '@/components/forms/field-utils';
import { ObjetoForm } from '@/features/objetos/objeto-form';
import { useObjetoForm } from '@/features/objetos/use-objeto-form';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';

/** O formulário, com o estado só enquanto o painel existe. */
function ObjetoDoPainel({ localidadeFixaTexto, ...opcoes }) {
  const objeto = useObjetoForm({ ...opcoes, noPainel: true });
  return (
    <ObjetoForm objeto={objeto} formId="form-novo-objeto" variante="painel" localidadeFixaTexto={localidadeFixaTexto} />
  );
}

/**
 * Painel Novo objeto da regra (T1 fase 3): os 8 formulários de Enviar objeto (`ObjetoForm`) num Sheet, sem sair da regra.
 * À direita no desktop (`sm:max-w-xl`), tela cheia no celular com "Voltar à regra" no topo (além do X). A localidade é
 * a da regra (fixa); o tipo e o nome vêm do campo que abriu (`contexto`: `{ id, campo, tipo, nome, opener }`,
 * e, vindo do Pedir com IA, `valores` (os campos do tipo) e `aoVoltar`, que recebe o foco depois do envio).
 *
 * O estado do formulário é só do painel: o da regra fica no reducer da página e não muda ao abrir ou fechar. Fechar com
 * alterações pede confirmação. Ao fechar sem enviar, o foco volta a quem abriu (o botão, ou o campo se quem abriu era a
 * mensagem "Objeto não encontrado"); depois de enviar, ao campo que abriu o painel.
 *
 * - tela: 'regra' | 'vpn' (T2), só para os textos. conversaIa: vai no pedido do objeto (selo).
 * - onCriado({ formType, nome, macs, vip, ippool, resposta }): o chamado do objeto foi criado (a página seleciona e mostra o toast).
 * - onFechar(): o painel fechou (enviado ou não).
 */
export function NovoObjetoPainel({ aberto, contexto, localidade, tela = 'regra', conversaIa, onCriado, onFechar }) {
  const { t } = useI18n();
  const daTela = (chave, vars) => t(`formularios.novoObjeto.${tela}.${chave}`, vars);
  const isDesktop = useMediaQuery('(min-width: 768px)');
  const tituloRef = useRef(null);
  const enviadoRef = useRef(false);
  const [sujo, setSujo] = useState(false);
  const [confirmar, setConfirmar] = useState(false);

  const fechar = () => {
    setConfirmar(false);
    onFechar();
  };
  const pedirFechar = () => (sujo ? setConfirmar(true) : fechar());

  const onEnviado = (enviado) => {
    enviadoRef.current = true;
    onCriado(enviado);
    fechar();
  };

  const devolverFoco = () => {
    const opener = contexto?.opener;
    if (!enviadoRef.current && opener?.isConnected) opener.focus();
    else if (contexto?.aoVoltar) contexto.aoVoltar();
    else if (contexto?.id) focusField(contexto.id);
    enviadoRef.current = false;
  };

  return (
    <>
      <Sheet open={aberto} onOpenChange={(open) => !open && pedirFechar()}>
        <SheetContent
          side={isDesktop ? 'right' : 'bottom'}
          className={cn('gap-0 p-0', isDesktop ? 'w-full sm:max-w-xl' : 'h-svh max-h-svh')}
          aria-describedby="novo-objeto-descricao"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            tituloRef.current?.focus();
          }}
          onCloseAutoFocus={(e) => {
            e.preventDefault();
            devolverFoco();
          }}
        >
          <SheetHeader className="flex-row items-start gap-2 border-b p-4 pr-12 sm:gap-3 sm:p-6 sm:pr-14">
            {!isDesktop && (
              <Button
                type="button"
                variant="ghost"
                className="-my-1 -ml-2 h-11 shrink-0 gap-1 px-2"
                onClick={pedirFechar}
              >
                <ArrowLeft aria-hidden="true" />
                {daTela('voltar')}
              </Button>
            )}
            <div className="grid min-w-0 flex-1 gap-1">
              <SheetTitle asChild className="text-lg leading-snug outline-none">
                <h2 ref={tituloRef} tabIndex={-1}>
                  {t('formularios.novoObjeto.titulo')}
                </h2>
              </SheetTitle>
              <SheetDescription id="novo-objeto-descricao" className="[overflow-wrap:anywhere]">
                {daTela('descricao', { localidade })}
              </SheetDescription>
            </div>
          </SheetHeader>

          {contexto && (
            <ObjetoDoPainel
              localidadeFixaTexto={daTela('localidadeFixa')}
              inicial={{ tipo: contexto.tipo, localidade, nome: contexto.nome, valores: contexto.valores }}
              conversaIa={conversaIa}
              onEnviado={onEnviado}
              onSujoChange={setSujo}
            />
          )}
        </SheetContent>
      </Sheet>

      <AlertDialog open={confirmar} onOpenChange={(open) => !open && setConfirmar(false)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t('formularios.novoObjeto.descartarTitulo')}</AlertDialogTitle>
            <AlertDialogDescription>{daTela('descartarTexto')}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="h-11 sm:h-10">{t('formularios.novoObjeto.continuar')}</AlertDialogCancel>
            <AlertDialogAction className="h-11 sm:h-10" onClick={fechar}>
              {t('formularios.novoObjeto.descartar')}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
