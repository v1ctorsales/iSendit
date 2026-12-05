# Deploy: responsável pelo chamado (migration 015)

Migration `supabase/migrations/015_responsavel.sql` e o código da branch `feat/responsavel`. **Nenhuma variável de ambiente
nova.** O que mudou: `docs/api.md` (`tasks.responsaveis`, `tasks.setResponsavel`, `responsavel` em `list`/`get`, filtro e
contagens), `docs/fluxos.md` (fluxo 21), `docs/frontend.md`, `docs/schema-atual.md`, `docs/dados.md` e `docs/i18n.md`.

Pré-requisito: a 014 já no banco (ou rodada junto, antes desta).

## Ordem

1. **A prévia** do topo da 015 (só leitura): deve aparecer um CHECK `tarefa_mensagens_tipo_check` com
   `tipo = ANY (ARRAY['mensagem', 'status'])`. Se o nome for outro, troque-o no `drop constraint` da migration.
2. **A 015 inteira** (`begin` … `commit`) e a conferência do fim: as duas colunas novas, a FK, o CHECK com
   `convalidated = true`, o índice `tasks_responsavel_idx`, 0 chamados com responsável e a função com
   `security_definer = false`, `anon_executa = false`, `authenticated_executa = false`, `service_role_executa = true`.
   O código no ar continua funcionando (coluna nullable, CHECK mais largo, função nova).
3. **O deploy.** Deploy sem a 015 = a lista de tarefas dá 500 (a coluna `responsavel_usuario` não existe). Depois dele,
   **nenhum chamado muda de status sem responsável**, inclusive os antigos (todos começam sem).
4. **Teste manual** (uma Administradora com um Admin e um Analista; um cliente com dois Admins e um Analista):
   - Administradora abre um chamado sem responsável: o Select de status está **desabilitado** com "Defina um responsável
     para poder mudar o status."; o mesmo no Admin do cliente;
   - Administradora (Admin) clica **Assumir** (o status passa a mudar): a linha da lista mostra "Você" na hora; toast "Responsável
     alterado." com **Desfazer** (desfazer volta para "Sem responsável");
   - passa o chamado para o **Analista** pelo Combobox: o Analista recebe o e-mail "Você é o responsável pelo chamado #N"
     (no idioma dele) com o link que abre o chamado; quem se assume não recebe e-mail;
   - Analista entra, filtra **Meus**: o chamado aparece, com as contagens certas; **Sem responsável** mostra os outros;
   - na conversa do chamado, dos **dois lados**: "{autor} definiu {nome} como responsável" (linha centralizada), sem o
     ponto de mensagem nova;
   - Admin do cliente abre o mesmo chamado: vê "{nome} · {Administradora}" e pode trocar por **outro Admin do cliente**
     (o Combobox só lista os Admins dele); a Administradora vê "{nome} · {cliente}" e pode tirar;
   - **Analista do cliente**: vê o responsável, sem Combobox nem Assumir;
   - rebaixar o Admin do cliente que é responsável para Analista (Clientes > Acesso): o chamado fica "Sem responsável" e
     o status volta a ficar bloqueado até alguém ser definido;
   - chamados antigos (todos nascem sem responsável) precisam de um responsável antes da próxima mudança de status: avise
     a equipe.
   - conferir lista e detalhe em 375 px e 1280 px, tema claro e escuro.

## Reversão

- Volte o deploy: o código anterior ignora as colunas novas (os eventos `responsavel` ficam no banco e não aparecem na
  conversa antiga, que os trataria como mensagem sem texto; se isso incomodar, use a reversão da migration).
- Para desfazer a 015: o bloco "Reversão" comentado no fim do arquivo (apaga os eventos de responsável).
