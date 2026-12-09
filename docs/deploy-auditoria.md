# Deploy da auditoria (fase 1: marcador `ISendIt#<nº>`; fase 2: cancelamento em cascata)

As duas fases vão juntas num deploy só. Ordem:

1. **`020_marcador_auditoria.sql`**: a qualquer momento antes do deploy (compatível com o código no ar: sem `numero` em
   `p_tarefa`, o trigger da 011 numera como antes). Já aplicada.
2. **`021_cancelamento_cascata.sql`**: **logo antes** do deploy. Entre ela e o deploy, o código no ar já cancela em cascata
   (é o banco), mas não manda o e-mail "Chamado #N cancelado" (e o aviso antigo de "aguardando cliente" também não sai:
   `afetados` vem vazio). Quanto menor o intervalo, melhor.
3. Deploy do código.

## 020 (marcador)

1. No SQL Editor, rode a prévia (comentada) de `supabase/migrations/020_marcador_auditoria.sql` e confira os resultados
   esperados.
2. Rode a migration inteira (`begin` … `commit`).
3. Rode a conferência (comentada no fim). **Não** chame `reservar_numero_chamado` para testar: gastaria um número.

## 021 (cascata)

1. Rode a prévia (comentada) de `supabase/migrations/021_cancelamento_cascata.sql`:
   - **Prévia 1**: só `reservar_numero_chamado` (a 020 está aplicada e `dependentes_em_cascata` ainda não existe).
   - **Prévia 2**: chamados que **hoje** estão em "Aguardando cliente" por causa de um objeto cancelado (a regra antiga da
     018). Só contagem e números, por Administradora:

     ```sql
     select t.empresa_destino_uuid as administradora,
            count(distinct t.id) as chamados,
            array_agg(distinct t.numero order by t.numero) as numeros
       from public.tasks t
       join public.tarefa_dependencias d on d.tarefa_id = t.id
       join public.tasks c on c.id = d.depende_de
      where t.status = 'aguardando_cliente' and c.status = 'cancelado'
      group by t.empresa_destino_uuid;
     ```

     A migration **não** cancela esses chamados (nenhum chamado existente muda). Decida com o cliente: cancelar à mão pela
     tela, ou o cliente pede o objeto de novo (a religação, que não mudou, volta o chamado para "Em andamento").
   - **Prévia 3**: nenhum `evento` fora da lista nova (o `validate` do CHECK passaria). Esperado: nenhuma linha.
2. Rode a migration inteira (`begin` … `commit`).
3. Rode a conferência (comentada no fim): as 2 funções com `security_definer = false` e execute só para `service_role`; o
   CHECK com `cancelada_cascata` e `convalidated = true`.

## Depois do deploy, conferir

- **Marcador:** um chamado novo de cada tipo (regra, IP, FQDN, MAC, grupo de endereços, serviço, grupo de serviços), com e
  sem comentário: o script termina em `set comment "<texto> | ISendIt#<nº>"` ou `set comment "ISendIt#<nº>"`, com o mesmo
  número da lista. Chamados antigos não mudam.
- **Cascata de teste** (numa localidade de teste): pedir um objeto, um grupo com ele e uma regra com o grupo; cancelar o
  objeto (o diálogo mostra "Os chamados #… e #… dependem deste objeto e também serão cancelados."); os três ficam
  Cancelado, cada dependente com o evento "Cancelado automaticamente porque…" na conversa, os objetos fora do autocomplete e
  o e-mail "Chamado #N cancelado" (sem script) para o cliente e o responsável (ou a Administradora). Reabrir o objeto não
  reabre os outros. Roteiro completo no resumo da fase 2 (`prompts/auditoria-fase-2-cascata.md`, "Ao terminar").

## Reverter

- **021** (com o código da fase 2 fora do ar): rode de novo o `create or replace function public.mudar_status_chamado`
  da `018_dependencias.sql` e `drop function public.dependentes_em_cascata(bigint);`. O CHECK novo pode ficar (aceita os
  eventos antigos); para voltar ao da 017, apague antes os eventos `cancelada_cascata` (bloco comentado no fim da 021).
  Chamados já cancelados em cascata continuam cancelados.
- **020** (só antes do deploy): o bloco `criar_chamado` da 019 e `drop function public.reservar_numero_chamado(uuid)`.
