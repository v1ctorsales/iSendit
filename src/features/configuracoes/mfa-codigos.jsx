import { useId, useState } from 'react';
import { Copy, Download } from 'lucide-react';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { DialogFooter } from '@/components/ui/dialog';
import { useI18n } from '@/i18n';
import { copyText } from '@/lib/clipboard';
import { AvisoAmbar } from './aviso-ambar';

/** Os 10 códigos de recuperação recém-criados: copiar, baixar e confirmar que guardou. */
export function CodigosRecuperacao({ codigos, onConcluir }) {
  const { t } = useI18n();
  const f = (chave) => t(`configuracoes.seguranca.mfa.${chave}`);
  const id = useId();
  const [guardei, setGuardei] = useState(false);
  const texto = `${f('codigosArquivo')}\n\n${codigos.join('\n')}\n`;

  const copiar = async () => {
    try {
      await copyText(texto);
      toast.success(f('copiado'));
    } catch {
      toast.error(f('copiarErro'));
    }
  };

  const baixar = () => {
    const url = URL.createObjectURL(new Blob([texto.replaceAll('\n', '\r\n')], { type: 'text/plain;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'isendit-codigos.txt';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="grid gap-4">
      <AvisoAmbar>{f('codigosAviso')}</AvisoAmbar>
      <ul className="grid gap-x-4 gap-y-1.5 rounded-md border bg-muted/50 p-3 text-center font-mono text-sm sm:grid-cols-2">
        {codigos.map((c) => (
          <li key={c}>{c}</li>
        ))}
      </ul>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" className="h-11 flex-1 sm:h-10" onClick={copiar} autoFocus>
          <Copy aria-hidden="true" />
          {f('copiar')}
        </Button>
        <Button type="button" variant="outline" className="h-11 flex-1 sm:h-10" onClick={baixar}>
          <Download aria-hidden="true" />
          {f('baixar')}
        </Button>
      </div>
      <label htmlFor={id} className="flex min-h-11 cursor-pointer items-center gap-3 text-sm">
        <input
          id={id}
          type="checkbox"
          checked={guardei}
          onChange={(e) => setGuardei(e.target.checked)}
          className="size-5 shrink-0 accent-primary"
        />
        {f('guardei')}
      </label>
      <DialogFooter>
        <Button type="button" className="h-11 sm:h-10" disabled={!guardei} onClick={onConcluir}>
          {f('concluir')}
        </Button>
      </DialogFooter>
    </div>
  );
}
