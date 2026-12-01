import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion';
import { cn } from '@/lib/utils';

/** Perguntas frequentes em Accordion (teclado: Tab entre perguntas, Enter/Espaço abre). */
export function Faq({ itens, className }) {
  return (
    <Accordion type="single" collapsible className={cn('rounded-xl border bg-card px-4 sm:px-6', className)}>
      {itens.map(({ pergunta, resposta }, i) => (
        <AccordionItem key={pergunta} value={`faq-${i}`}>
          <AccordionTrigger className="py-4 text-base">{pergunta}</AccordionTrigger>
          <AccordionContent className="max-w-prose text-[15px] leading-relaxed text-muted-foreground">
            {resposta}
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
