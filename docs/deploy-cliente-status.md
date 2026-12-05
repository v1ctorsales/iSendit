# Deploy: o Admin do cliente vê o script e muda o status (migration 014)

Migration `supabase/migrations/014_cliente_status.sql` e o código da branch `feat/cliente-status`. **Nenhuma variável de
ambiente nova.** O que mudou: `docs/api.md` (`tasks.get` e `tasks.updateStatus` por papel e perfil, `perfis` por papel),
`docs/fluxos.md` (fluxo 20), `docs/frontend.md`, `docs/schema-atual.md` e `docs/dados.md`.

Pré-requisito: as fases de usuários (012 e 013) já no banco. Se elas ainda não subiram, faça o roteiro de
`docs/deploy-usuarios.md` até o teste manual e **rode a 014 junto com a 013** (antes do deploy); o passo 4 abaixo entra
depois do `pos-deploy-usuarios.sql`.

## Ordem

1. **A 014 inteira** (`begin` … `commit`) e a conferência do fim: a função `mudar_status_chamado` com
   `security_definer = false`, `anon_executa = false`, `authenticated_executa = false` e `service_role_executa = true`.
   O código no ar continua funcionando (função nova; ele segue chamando a `mudar_status_tarefa_usuario`).
2. **O deploy.** Deploy sem a 014 = mudar status dá 500 (para a Administradora também).
3. **Teste manual** (com um cliente de teste que tenha um usuário Admin e um Analista):
   - Admin do cliente abre um chamado da empresa dele: aparece a seção **Script** com "Script gerado para a sua
     administradora aplicar no firewall."; **Copiar** cola o script indentado;
   - no Select de status, não aparece "Aguardando cliente"; mudar para **Concluído** com um comentário: o diálogo diz "A
     administradora verá este comentário…", a linha muda na hora;
   - na Administradora: a conversa do chamado mostra "{nome} mudou o status…" com o comentário e o ponto de mensagem nova;
     chega o e-mail "{cliente} mudou o chamado #N para Concluído" (sem o texto do comentário);
   - Administradora põe outro chamado em **Aguardando cliente**: no cliente, o Select mostra a opção só como o status atual
     (desabilitada) e as outras continuam escolhíveis;
   - Analista do cliente: sem a seção Script e sem o Select (só o badge);
   - Admin do cliente abre um **objeto** (FQDN) e depois **cancela** o chamado: aparece "Cancelar o chamado #N? A
     administradora será avisada e os objetos criados por ele saem do inventário."; confirmado, o objeto some do
     autocomplete de objetos da localidade e a Administradora recebe o e-mail na hora (mesmo dentro dos 10 minutos);
   - a Administradora (Admin e Analista) muda status como antes, e o cliente recebe o aviso como antes.
   - Conferir o detalhe em 375 px e 1280 px (Select, diálogo e script sem quebrar a tela).
4. **`supabase/sql/pos-deploy-cliente-status.sql`**: confere que nada cita a `mudar_status_tarefa_usuario` e a remove.
   Depois disto, voltar ao código anterior exige recriá-la (copie-a da 012).

## Reversão

- Antes do passo 4: volte o deploy (o código anterior usa a `mudar_status_tarefa_usuario`, que continua lá). Eventos de
  status gravados pelo cliente ficam na conversa com `autor_papel = 'filha'` (aparecem como do cliente).
- Para desfazer a 014: o bloco "Reversão" comentado no fim do arquivo (`drop function`).
