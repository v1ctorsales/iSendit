# Deploy: chamados com número, conversa e "Aguardando cliente"

Migration `supabase/migrations/011_chamados_conversa.sql` e o código da branch `feat/chamados-conversa`. **Nenhuma variável de
ambiente nova.** O que mudou: `docs/api.md` (tasks `mensagens | enviarMensagem | marcarLida`, `updateStatus` com `comentario`,
`updatePreferencias` com `emailMensagens`), `docs/fluxos.md` (fluxos 13 e 14) e `docs/frontend.md`.

## Ordem

1. **Pré-requisito:** a 010 aplicada e o código da criptografia no ar (a 011 substitui `importar_config_cifrado`, criada pela 010).
2. **Migration 011** no SQL Editor:
   - a PRÉVIA sozinha (descomente): chamados por Administradora, chamados sem Administradora (ficam sem número, a tela mostra
     "—") e os status em uso (todos têm que estar na lista nova);
   - o arquivo inteiro (`begin` … `commit`). O `lock` de `tasks` só bloqueia escritas por alguns segundos;
   - a conferência do fim: números sem buraco nem repetição por Administradora e contador = maior número; `tasks_status_check`
     validado com `aguardando_cliente`; RLS ligado em `tarefa_mensagens` e `tarefas_numeracao`; funções com
     `security_definer = false`, `anon_executa = false`, `service_role_executa = true`; os 2 triggers e o índice único.

   O código no ar continua funcionando com a 011 (só aditiva: o trigger numera os chamados que ele criar e o CHECK novo é mais
   largo). Ele muda status com um update direto, que continua valendo, só que sem evento na linha do tempo.
3. **Deploy** do código. Deploy **sem** a 011 = a lista de tarefas falha (coluna `numero`).
4. **Teste manual** (Administradora e um cliente de teste, em duas janelas):
   1. Cliente envia 2 chamados: os toasts mostram "Chamado #N enviado!" com números seguidos; a lista mostra `#N` (os antigos
      continuam com o número dado pelo backfill). Buscar `#N` e `N` acha o chamado.
   2. Administradora muda o status com e sem comentário: o diálogo abre; o comentário aparece na aba Conversa do chamado como
      evento de status, nos dois lados. `Ctrl+Enter` confirma.
   3. "Aguardando cliente" sem comentário: o diálogo não deixa confirmar. Com comentário: o cliente recebe o e-mail
      "Chamado #N aguarda sua ação".
   4. Cliente responde na Conversa: o status volta sozinho para "Em andamento" (evento automático na linha do tempo) e a
      Administradora vê o ponto de "mensagem nova" na lista em até 1 minuto; abrir a conversa tira o ponto.
   5. O e-mail de mensagem (no máximo 1 a cada 10 min por chamado e destinatário) abre direto na conversa
      (`/tarefas?chamado=<id>&aba=conversa`). O texto da mensagem **não** vai no e-mail.
   6. Configurações > Preferências > Notificações: desligar; uma mensagem nova não gera e-mail (o log diz que foi pulado).
   7. Configurações > Clientes > cliente > Localidades > Configurar > Voltar (volta para o cliente, foco no "Configurar");
      o voltar do navegador faz o mesmo; refresh com a localidade aberta e Voltar; trocar o cliente da localidade em Geral,
      salvar e Voltar (vai para o cliente novo); excluir a localidade (volta para o cliente).
   8. Localidade sem cliente: o aviso âmbar aparece acima da lista de clientes, "Ver" lista as localidades, "Configurar" abre o
      painel sem cliente; escolher um cliente e salvar põe o cliente na URL.
   9. Links antigos: `/configuracoes?aba=localidades`, `/configuracoes?aba=localidades&localidade=<nome>&secao=importar` e
      `/configuracoes?aba=interfaces&localidade=<nome>` abrem a aba Clientes (com o painel certo).
5. **Criptografia:** `npm run cripto -- verificar` passa a conferir também `tarefa_mensagens.texto` (`docs/cripto.md`).

## Reversão

Voltar o código para o commit anterior funciona com a 011 aplicada (ela é aditiva). Para desfazer a 011 no banco (só com o
código novo fora do ar), use a reversão comentada no fim do arquivo. Antes, mude os chamados em `aguardando_cliente` para outro status: o CHECK antigo não os
aceita. A reversão apaga as mensagens das conversas (a tabela `tarefa_mensagens`) e os números.
