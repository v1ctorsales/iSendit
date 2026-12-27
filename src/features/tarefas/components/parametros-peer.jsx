import { Copy, Send } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n';
import { copyText } from '@/lib/clipboard';
import { parametrosParaPeer, textoDosParametros } from '@/lib/vpn';

/** Quadro "Parâmetros para o peer" (T2): para todos que veem o chamado, mesmo bloqueado. Nunca recebe a chave. */
export function ParametrosPeer({ info }) {
  const { t } = useI18n();
  const p = (chave) => t(`tarefas.parametrosPeer.${chave}`);
  const grupos = parametrosParaPeer(info, t);

  const copiar = async () => {
    try {
      await copyText(textoDosParametros(grupos, t));
      toast.success(p('copiado'));
    } catch {
      toast.error(p('erroCopiar'));
    }
  };

  return (
    <section aria-labelledby="detalhe-peer" className="space-y-3 rounded-lg border p-3 sm:p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 flex-1 basis-56 space-y-1">
          <h3 id="detalhe-peer" className="flex items-center gap-2 text-sm font-semibold">
            <Send className="size-4 text-muted-foreground" aria-hidden="true" />
            {p('titulo')}
          </h3>
          <p className="text-xs text-muted-foreground">{p('ajuda')}</p>
        </div>
        <Button type="button" variant="outline" className="h-10" onClick={copiar}>
          <Copy aria-hidden="true" />
          {p('copiar')}
        </Button>
      </div>
      {grupos.map((g) => (
        <div key={g.titulo} className="space-y-1.5">
          <h4 className="text-xs font-semibold text-muted-foreground">{g.titulo}</h4>
          <dl className="m-0 grid gap-1 text-sm">
            {g.linhas.map((l) => (
              <div key={l.rotulo} className="grid gap-x-3 sm:grid-cols-[11rem_1fr]">
                <dt className="text-muted-foreground">{l.rotulo}</dt>
                <dd className="m-0 min-w-0 break-words">{l.valor}</dd>
              </div>
            ))}
          </dl>
        </div>
      ))}
      <p className="border-t pt-3 text-sm font-medium">{p('aviso')}</p>
    </section>
  );
}
