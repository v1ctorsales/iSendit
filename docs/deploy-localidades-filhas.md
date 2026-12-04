# Deploy: uma empresa Filha por localidade

Migration `supabase/migrations/008_localidade_uma_filha.sql` + o código da branch `feat/localidades-por-filha`.
A 007 (`localidades_filhas`, N:N) já está aplicada e **não muda**; a 008 a substitui.
Ordem: **prévia → 008 → conferência → deploy → Pai associa as sem Filha → limpeza.**

1. **Prévia (só leitura).** No SQL Editor, descomente e rode só a consulta "PRÉVIA" do topo da 008 (e, com o mesmo `with`,
   o "Total por decisão"). Ela mostra, por Pai e localidade, as Filhas vinculadas hoje (com quantas tarefas cada uma enviou
   para a localidade e a data da última) e a decisão:
   - `uma_filha` e `unica_filha_da_pai`: recebem a Filha;
   - `varias_filhas` e `sem_vinculo`: **ficam sem Filha** (ninguém vê até a Pai escolher).

   O total de `varias_filhas` + `sem_vinculo` é quanto ficará sem Filha. Se quiser decidir `varias_filhas` pela Filha com mais
   tarefas, descomente o bloco opcional "4)" da 008 antes de rodá-la (leia o risco no comentário: as outras Filhas perdem o acesso).
2. **Migration.** Rode o arquivo 008 inteiro.
3. **Conferência.** As consultas do fim da 008: coluna `filha_uuid` (uuid, nullable), FK com `ON DELETE SET NULL`, índice
   `localidades_empresa_filha_idx`; `criar_localidade` (args `p_pai uuid, p_nome text, p_filha uuid`) e `atualizar_localidade`
   com `security_definer = false`, `anon_executa = false`, `service_role_executa = true`; nenhuma das funções da 007; e o resumo
   por Pai (localidades, com Filha, sem Filha e os nomes das sem Filha).
4. **Deploy** do código logo em seguida. Localidades criadas pelo código antigo entre o passo 2 e o deploy ficam sem Filha; se
   passar tempo, rode de novo só o bloco "Conversão 2)" (Pai com uma Filha só, só mexe onde `filha_uuid is null`) imediatamente
   antes do deploy.
5. **Pai associa as sem Filha** em Configurações > Localidades: o alerta "N localidades não têm empresa Filha…" e o botão
   "Mostrar" filtram a lista; "Configurar" > Geral > Empresa Filha > Salvar.
6. **Limpeza (depois de conferido, irreversível).** `supabase/sql/pos-deploy-localidades-filhas.sql`: `drop table
   public.localidades_filhas` (exporte antes se quiser guardar os vínculos antigos). O `pos-deploy-rls.sql` já não cita a tabela.

## Ordem trocada

- **Deploy antes da migration:** quebra para **todos**. A coluna `filha_uuid` e as funções novas não existem: 500 na lista de
  localidades, no envio de regras e objetos, em Informações e ao criar ou salvar localidade. Correção: rodar a 008 na hora
  (não precisa de novo deploy).
- **Migration sem deploy:** não muda nada no app no ar (main). O código antigo não usa a coluna nem as funções, e as Filhas
  continuam vendo todas as localidades até o deploy.

## Reversão

Com o código novo no ar, reverta o deploy **antes** de desfazer a migration. Só então, se quiser, rode o bloco "Reversão"
comentado no fim da 008 (drop das 2 funções, do índice e da coluna). A `localidades_filhas` continua no banco até o passo 6,
então nada se perde enquanto a limpeza não rodar.
