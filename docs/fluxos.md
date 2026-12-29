# Fluxos ponta a ponta

Cada fluxo lista: tela → função → rota → tabelas → efeitos colaterais.

## 1. Login
```
PageLogin.handleSubmit
  → AuthContext.login(username, password)
    → POST /api/handleAccount {action:'login'}
      → empresas: select por email → bcrypt.compare → jwt.sign(1h)
    ← {success, token, uuid, destinataria, empresaPai_uuid}
  → estado do contexto + localStorage(authToken, uuid, destinataria, empresaPai_uuid)
→ navigate('/tarefas') → EnviosPage escolhe Recebidas (pai) ou Enviadas (filha)
```

## 2. Restaurar sessão (refresh)
```
AuthProvider monta com isAuthenticated=false
App renderiza → rota protegida → <Navigate to="/login">     ← acontece antes do efeito
useEffect lê localStorage → isAuthenticated=true → usuário fica em /login com a sidebar visível
```
(É o bug do "refresh joga para o login".)

## 3. Logout
```
SideBar "Sair" → <Link to="/login"> + console.log('a')
→ logout() NUNCA é chamado → localStorage continua → sessão segue ativa
```

## 4. Esqueci a senha / reset
```
PageLogin.handleForgotPassword (Swal input e-mail)
  → POST /api/handleAccount {action:'forgetPassword', email}
    → empresas: select email → jwt.sign({email}, 30m) → Gmail: link BASE_URL/reset-password?token=…
Usuário abre o link → ResetPassword
  → useEffect: POST {action:'validateToken', token}
  → submit: POST {action:'setNewPassword', token, newPassword}
    → jwt.verify → bcrypt.hash → empresas.update(senha)
  → navigate('/login') após 2s
```

## 5. Pai configura localidades e interfaces (Configurações)
```
FormConfigurar (abas só para pai)
  Localidades → EditableLocalidades
     add    → POST sendNewInterfaceOuLocalidade {type:'localidades', nome, empresa:uuid} → localidades W
     rename → POST updateInterfaceOuLocalidade {type:'localidades', oldName, newName, empresa} → localidades U (órfãos!)
     delete → POST deleteInterfaceOuLocalidade {type:'localidades', nome, empresa} → interfaces D + localidades D
  Interfaces → EditableInterfaces (escolhe a localidade)
     list   → GET getInterfaceOuLocalidade?type=interfaces&localidade&empresa
     add/rename/delete → mesmas rotas com type:'interfaces'
```

## 6. Pai importa o config do FortiGate
```
ImportarDados
  [?] handleHelpClick mostra o script de console para exportar (show system zone/interface, firewall address/addrgrp, service…)
  handleEditClick(localidade) → Swal com <input file .txt>
    → POST /api/getInterfaceOuLocalidade (multipart: file, localidade, empresa:uuid, action:'import')
      → formidable → lê o arquivo → parse (zonas, interfaces+alias, address, addrgrp)
      → DELETE interfaces e objetos da (empresa, localidade)
      → INSERT interfaces (lotes de 50) + INSERT objetos
    ← {interfaces:[…], objetos:[…]}  (o front ignora e só mostra "Sucesso")
```

## 7. Filha envia regra de firewall
```
FormRegraFW
  mount  → GET localidades da empresa pai (empresaId = empresaPai)
  escolhe localidade → GET interfaces (+ 'any', 'virtual-wan-link') e GET handleObjects
  preenche (chips para objetos/users/grupos/portas)
  handleSubmit → sendFormDataComponent → POST /api/sendFormFW
     → empresas R (filha → pai) → monta script HTML (config firewall policy / edit 0 …)
     → tasks W (status 'aberto', destino = empresaPai DO BODY)
     → Gmail para o e-mail da pai (script + detalhes)
  ← toast "Regra de Firewall enviada!"
```

## 8. Filha envia objeto (IP / FQDN / Address Group)
```
Form (aba)
  mount → GET localidades (pai); escolhe localidade → GET handleObjects (membros do grupo)
  handleSubmit(formType) → sendFormDataComponent (interna) → POST /api/sendFormData
     → empresas R → objetos R (duplicado? 409) → script HTML
     → tasks W → objetos W (já entra no inventário) → Gmail para a pai
  ← toast "Objeto enviado!"
```

## 9. Pai trabalha a tarefa
```
PageSeeAllTasksRecebidas
  mount → POST getTasksDestinataria {uuid} → últimas 10
  "Detalhes" → POST getTasksDestinataria {uuid, taskId} → Swal (campos + <pre> script + Copiar + <select status>)
     Copiar → copyToClipboard (remove HTML; perde a indentação)
     troca status → handleStatusChange → POST updateOrDeleteTask {type:'update', status, taskId} → tasks U
        (depois do MySwal.update os listeners morrem; uma segunda troca no mesmo modal não funciona)
```

## 10. Filha acompanha
```
PageSeeAllTasks → POST getTasks {uuid} → últimas 10 → "Detalhes" mostra campos SEM o script, status só leitura
```
Não havia notificação para a filha quando o status mudava. Desde a 011: comentário de status e `aguardando_cliente` geram e-mail e aparecem na conversa (fluxo 13).

## 11. Informações / Ajuda / Planos
- `Informacoes` → `POST getEmpresaInfo {uuid, destinataria}`: pai vê as filhas; filha vê a pai.
- `PageAjuda`: contatos fixos e lorem ipsum.
- `PagePlano` (`/signup`): preços fixos e WhatsApp. Não há fluxo de cadastro.

## 12. Administradora cadastra um cliente (convite por e-mail, migration 009)
```
Configurações > Clientes > "Adicionar cliente" (nome, e-mail, idioma do convite)
  → POST /api/account {type:'createCliente'}
    → criar_cliente (conta pendente, senha aleatória, e-mail único sem diferenciar maiúsculas)
    → token de convite (7 dias, segredo = JWT_SECRET + hash da senha aleatória) → Resend (no idioma escolhido, replyTo = Administradora)
    → empresas.convite_enviado_em
  ← { cliente, convite: { enviado } }  → toast + painel do cliente em Localidades ("Nova localidade para este cliente")
Cliente abre /convite?token=…
  → validateConvite → "Crie sua senha" → acceptConvite (grava a senha, convite_pendente = false, numa atualização só)
  ← resposta de login → entra direto em /firewall
Reenviar (painel ou "Esqueci minha senha" da conta pendente) → senha aleatória nova (o link anterior morre), 60 s entre envios,
30 por hora por Administradora.
Excluir (painel > zona de perigo, digitando o nome) → excluir_cliente: localidades ficam sem cliente (ou saem, com a caixa);
tarefas ficam. O token do cliente excluído dá 401 no próximo `me` (logout).
```

## 13. Conversa no chamado e status com comentário (migration 011)
```
TaskList (?chamado=<id>&aba=conversa) → TaskDetailSheet, aba Conversa → Conversa
  mount → POST /api/tasks {type:'mensagens', taskId} (15 s enquanto aberta e visível; "Carregar anteriores" = antesDe)
        → marcarLida (lida_<papel>_em) → o ponto de "mensagem nova" sai da lista
  enviar → POST {type:'enviarMensagem', taskId, texto} → paraGravar (cifra) → enviar_mensagem_tarefa
     (Filha num chamado aguardando_cliente → status em_andamento + evento automático)
     → aviso por e-mail ao outro lado (waitUntil; 1 a cada 10 min por chamado; respeita email_mensagens)
Pai, aba Detalhes: escolhe o status → Dialog "Mudar status para" (comentário; obrigatório em aguardando_cliente)
  → POST {type:'updateStatus', taskId, status, comentario} → mudar_status_tarefa (status + evento + objetos se cancelado)
  → aviso ao Cliente se houve comentário (aguardando_cliente: sempre, sem o limite de 10 min)
E-mail: "Nova mensagem no chamado #N" com o link /tarefas?chamado=<id>&aba=conversa (sem o texto da mensagem).
Preferências > Notificações: updatePreferencias {emailMensagens} liga/desliga os avisos da empresa.
```

## 14. Administradora configura uma localidade (pela aba Clientes)
```
Configurações > Clientes > Gerenciar <cliente> > Localidades > Configurar  (push; state.voltarParaCliente)
  → ?aba=clientes&cliente=<uuid>&secao=localidades&localidade=<nome>&lsecao=geral|interfaces|importar
  → LocalidadePainel (Geral, Interfaces, Importar config); o painel do cliente fecha (um por vez)
  Voltar → navigate(-1) (chegou por push, mesmo cliente) ou replace sem localidade, com secao=localidades
  Trocar o cliente em Geral e salvar → cliente da URL acompanha (replace); excluir → volta para o cliente
Localidades sem cliente: aviso âmbar acima da lista de clientes → Ver → Configurar (?aba=clientes&localidade=<nome>)
Links antigos ?aba=localidades|interfaces|importar → links-antigos.js (replace) depois de carregar localidades e clientes
```

## 15. Login e sessão por usuário (migration 012)
```
PageLogin → POST /api/account {type:'login', username, password}
  → usuarios: busca pelo email_hash → bcrypt.compare (pendente = o mesmo 401) → empresa do usuário
  ← { token (sub empresa, usr, perfil, v), uuid, destinataria, nome, idioma (do usuário), usuario: { id, nome, perfil, dono } }
  → ultimo_acesso_em em segundo plano
Toda ação autenticada → defineEndpoint → carregarSessao (RPC sessao_usuario): papel, pai e perfil do BANCO
  (removido, pendente, outra empresa ou sessao_versao diferente = 401; perfil fora de `perfis` = 403 perfil, o front só avisa)
AppShell → useMe → usuario sem nome (migrado) → Dialog "Como devemos chamar você?" → updateMeusDados
Segurança > Senha → Trocar senha → changePassword → sessao_versao + 1 (outras sessões caem) ← token novo
```

## 16. Admin convida um usuário (da própria empresa ou de um cliente)
```
Configurações > Usuários (ou Clientes > painel > Acesso) > Adicionar usuário (nome, e-mail, perfil, idioma)
  → POST /api/account {type:'createUsuario', clienteUuid?} → contar_convites_hora (30/h com os clientes) → criar_usuario
  → Resend (email.conviteUsuario, replyTo = quem convidou, tag convite_usuario)
Pessoa abre /convite?token=… → validateConvite (empresa, convidadoPor, perfil, precisaNome) → acceptConvite → entra
Remover acesso → deleteUsuario → a próxima requisição dele = 401 (as mensagens dele ficam, com o nome gravado)
```

## 17. Perfis
```
Admin: tudo. Analista: tarefas (listar, ver, conversar, mudar status só na Administradora, abrir regra/objeto), listas de rede,
me, preferências, o próprio nome e a própria senha. Menu igual; em Configurações, só Informações (sem "Gerenciar clientes")
e Preferências. Proprietário: admin fixo, não sai; cliente novo nasce com o proprietário = o responsável informado.
Conversa: bolhas com "Nome · Empresa" ("Você" nas minhas); avisos por e-mail para cada usuário com o aviso ligado.
```


## 18. Administradora se cadastra pelo site e testa o Pro (migration 013)
```
Site: "Testar o Pro" (landing, /precos, menu, /como-funciona) ou "Teste grátis por 14 dias" no login → /cadastro (/signup redireciona)
  → POST /api/account {type:'signup', empresa, nome, email, idioma, site (honeypot), abertoHa}
    → descarta robô (honeypot ou < 3 s) → contar_cadastros (3/h por IP, 30/h) → busca pelo email_hash
    → novo: cadastrar_administradora (Administradora em teste sem prazo + proprietário pendente) → Resend "Confirme seu e-mail"
    → existente: reenvia a confirmação / o convite, ou "você já tem uma conta" (1/h)
  ← sempre a mesma mensagem → "Confira seu e-mail" ("Não chegou? Reenviar" depois de 60 s)
Link /convite?token=… → validateConvite (tipo 'cadastro') → "Confirme seu e-mail e crie sua senha"
  → acceptConvite → aceitar_convite (senha + iniciar_teste: acesso_ate = agora + 14 dias)
  ← resposta de login + iniciouTeste → /tarefas com o cartão "Primeiros passos" (cliente, localidade, equipe)
AppShell (usuários da Administradora em teste): faixa "Teste do Pro: faltam N dias." (âmbar nos 3 últimos), link
/contato?interesse=assinar, dispensável até o próximo login. Clientes não veem.
```

## 19. Conta expirada (fim do teste ou do prazo)
```
Qualquer ação autenticada → defineEndpoint → carregarSessao (sessao_usuario.conta) → expirada e sem contaInativa
  → 403 conta_inativa { motivo, administradora? }
Front: api() dispara auth:conta-inativa → AuthContext marca a conta como expirada (sem toast de erro) e relê o me
  → AppShell troca todas as telas por ContaInativa; menu só Preferências e Sair
     Administradora: "Seu período de teste terminou" / "O acesso desta conta expirou" + "Falar com a gente"
     Cliente: "Acesso suspenso" com o nome da Administradora
Login continua funcionando (cai direto na tela de conta inativa). Os dados ficam.
Assinou: npm run cripto -- liberar-conta --email … --plano … (--ate | --sem-limite) --aplicar → vale na próxima requisição.
Nunca confirmados: npm run cripto -- limpar-cadastros (mais de 8 dias desde o último link).
```

## 20. Admin do cliente vê o script e muda o status (migration 014)
```
Cliente (perfil Admin) → TaskDetailSheet, aba Detalhes
  get → script + script_formato (Analista do cliente: sem script) → seção Script com "Script gerado para a sua administradora
        aplicar no firewall." e o Copiar
  Select de status (sem "Aguardando cliente"; num chamado nele, só como o status atual) → Dialog com comentário opcional
     ("A administradora verá este comentário…"); Cancelado = "Cancelar o chamado #N?" (botão destrutivo)
  → POST /api/tasks {type:'updateStatus', taskId, status, comentario?}
    → perfisDaAcao (filha: só admin; Analista = 403 perfil) → aguardando_cliente = 422 status_nao_permitido
    → mudar_status_chamado(p_papel 'filha'): chamado por empresa_origem_uuid (outro cliente = 404), evento autor_papel 'filha'
       + autor_usuario/autor_nome; comentário = conversa "nova" para a Administradora; cancelado apaga os objetos da tarefa
       na empresa da Administradora (voltar não recria)
    → aviso por e-mail aos usuários da Administradora com email_mensagens (10 min por chamado; cancelar força)
Analista do cliente: status só leitura (badge), sem script.
```

## 21. Responsável pelo chamado (migration 015)
```
TaskDetailSheet, aba Detalhes (Administradora: Admin e Analista; cliente: só Admin)
  useResponsaveis → POST /api/tasks {type:'responsaveis'} → os meus: usuários ativos da Administradora | Admins ativos do cliente
  Combobox (nome + perfil, "Sem responsável") ou "Assumir"
  → POST {type:'setResponsavel', taskId, responsavelId|null} → definir_responsavel_chamado
     (pessoa de outro lado/pendente/Analista do cliente = 400 responsavel_invalido; outro chamado = 404)
     → tasks.responsavel_usuario + evento 'responsavel' (nome da hora; não marca a conversa como nova)
     → e-mail "Você é o responsável pelo chamado #N" para a pessoa (não para quem se escolheu; respeita email_mensagens)
  ← otimista na lista e no detalhe; toast "Responsável alterado." com Desfazer
Lista: coluna Responsável; filtro Todos / Meus / Sem responsável (?responsavel=meus|sem) com as contagens
Responsável do outro lado: "João · Cliente X"; qualquer lado troca ou tira. Analista do cliente: só lê.
Sem responsável, o status não muda: Select desabilitado com "Defina um responsável para poder mudar o status." e, no
servidor, updateStatus = 422 sem_responsavel (só comentar continua livre).
Rebaixar o Admin do cliente para Analista: sai de responsável dos chamados do cliente. Remover o usuário: FK set null.
```

## 22. Importação do FortiGate (T0, migration 016)
```
Configurações > Clientes > localidade > Importar config  ("Última importação: …" de inventarioStatus)
  cliente roda no console: show system zone/interface/sdwan, firewall address/addrgrp, service custom/group,
  user local/group e show firewall policy | grep "set name" (src/config/fortigate.js) → .txt
  → POST /api/localidades {type:'import', localidade, conteudo}
    → parseFortigateConfig: zonas (+ membros), SD-WAN habilitado (membros saem da lista; sem set zone = virtual-wan-link),
       interfaces, endereços (MAC), addrgrp, serviços (info curto), grupos de serviço, usuários e grupos (só type/member:
       nenhuma senha), nomes de regras (set name de profundidade zero)
    → cifrarLinha: nome/info dos objetos (nome_hash por espaço de nomes), membros das zonas e regras_nomes (JSON cifrado)
    → importar_config_t0 (uma transação; mantém objetos de tarefas não concluídas; importado_em = now())
  ← { contagem, importadoEm, objetosDeTarefaMantidos } (só números) → quadro por categoria; aviso âmbar sem serviços ou
     sem nomes de regras; invalida interfaces, objetos e inventário da localidade
Seção Interfaces: zona e zona SD-WAN com selo (InterfaceBadge) e os membros no tooltip. O arquivo não é guardado.
```

## 23. Cliente abre uma regra só com o que existe no firewall (T0 fase 2)
```
Enviar regra → localidade → interfaces (any + as da localidade, zonas com selo e membros), objetos (inventário, 5 min;
  volta ao focar a janela) e inventarioStatus
  temServicos = false → aviso "precisa ser reimportada" e envio desabilitado (a Administradora vê o aviso com "Importar"
  no painel da localidade)
  campos restritos (ChipsInput allowFreeText=false): endereço origem/destino (destino sem MAC), serviço, usuários, grupos;
  digitar filtra sem diferenciar maiúsculas, entra o nome do inventário; o que não existe fica no campo com o aviso
  endereço/serviço não encontrado → "Abrir Enviar objeto" em aba nova (/objetos?localidade=&tipo=ip|servico&nome=); desde a T1
    fase 3, "Criar novo objeto" abre o painel Novo objeto na própria regra (fluxo 27)
  nome (35, contador) → 300 ms → POST /api/tasks {type:'verificarNome', localidade, espaco:'regra', nome}
     → { livre } | { livre: false, motivo: firewall | chamado } → mensagem no campo e envio bloqueado
  enviar → POST {type:'createRegra', …} → 409 inventario_desatualizado | 409 nome_duplicado | 400 objeto_inexistente | 200
```

## 24. Cliente pede um objeto: MAC, serviço ou grupo de serviços (T0 fase 3)
```
Enviar objeto (/objetos?localidade=&tipo=&nome= pré-preenche; o link "Abrir Enviar objeto" da regra mandava tipo=ip|servico até a T1 fase 3; links antigos continuam valendo)
  tipo em dois grupos: Endereços (IP/Subnet, FQDN, MAC, Grupo) | Serviços (Serviço, Grupo); trocar mantém nome, localidade,
  comentário e observação (trocar entre os dois grupos limpa os membros)
  nome (79, contador) → 300 ms → POST /api/tasks {type:'verificarNome', localidade, espaco:'endereco'|'servico', nome}
     → { livre } | { livre: false, motivo } → "Já existe um objeto com este nome neste firewall." e envio bloqueado
  MAC: chips (aa:bb:… ou AA-BB-…, normalizados), até 50
  Serviço: tipo TCP/UDP/SCTP (linhas: protocolo + portas de destino + origem opcional da linha; "+ Adicionar protocolo",
  mínimo 1 linha; até 16 por protocolo; porta repetida no mesmo protocolo = erro) | ICMP (tipo) | IP (número do protocolo)
  → servidor junta as linhas por protocolo: set tcp-portrange 2222 8443:1024-65535 / set udp-portrange 2222 (sem set protocol)
  Grupo de serviços / de endereços: ChipsInput restrito ao inventário (useObjetos; servico+grupo_servico | endereco+grupo_endereco)
  enviar → POST {type:'createObjeto', formType: mac|servico|grupoServico|…, …}
    → 400 validação → 404 localidade → 409 nome_duplicado (mesmo espaço, sem diferenciar maiúsculas: inventário e chamados
      não concluídos) → 400 objeto_inexistente (membro fora do inventário)
    → script (address type mac | service custom | service group) → tasks (protocolo/porta/membros cifrados)
    → objetos (origem 'tarefa', categoria do tipo) → e-mail para a Administradora (tipo no assunto, campos do tipo)
  ← "Chamado #N enviado!"; invalida tarefas, objetos da localidade e as verificações de nome
Cancelar o chamado tira o objeto do inventário (tarefa_id); a próxima importação substitui o de um chamado aplicado.
```

## 25. Perfis de segurança na regra (T1 fase 1, migration 017)
```
Importação: SCRIPT_EXPORTACAO com show system settings (ngfw-mode) e os 7 shows de perfis
  → parser: ngfwModo (sem a linha ou sem a seção = profile-based; settingsPresente avisa), perfis por categoria (só os edit
     de primeiro nível; AV/Web info = proxy | flow) → importar_config_t1 (+ localidades.ngfw_modo)
  ← contagens das 7 categorias, ngfwModo, settingsPresente → quadro + "Modo NGFW: …" (aviso âmbar sem system settings)
Painel da localidade: "Modo NGFW: profile-based | policy-based | ainda não lido"
Enviar regra → seção "Perfis de segurança" (depois de Serviço, desligada) ← inventarioStatus { ngfwModo, temPerfis } + useObjetos
  Negar: seção fechada com "só valem para Permitir" (e os valores limpos) · policy-based: aviso, sem perfis ·
  ngfwModo null ou sem perfis importados: "Reimporte esta localidade…" (a regra segue sem perfis nos dois casos)
  ligar → Perfis individuais (inspeção flow padrão; SSL/SSH obrigatório, pré-seleciona certificate-inspection se existir;
     AV, Web Filter, DNS Filter, Application Control, IPS: ao menos um) ou Profile Group (só o grupo)
  AV/Web proxy só aparecem no modo proxy; voltar para flow limpa o proxy escolhido, com aviso
  enviar → createRegra { ..., perfis } → 400 perfis_deny | perfis_indisponiveis | objeto_inexistente (perfis.x) | perfil_proxy
  → script com utm-status … antes de set nat → tasks.perfis cifrado → e-mail com os perfis → detalhe do chamado mostra os perfis
Profile Group: o script NÃO leva inspection-mode nem ssl-ssh-profile (a especificação só pede utm-status, profile-type group e
profile-group: o grupo já traz o SSL dele). Decisão registrada aqui de propósito (T1 fase 1).
```

## 26. Dependência de objeto pendente (T1 fase 2, migration 018)
```
Cliente pede o objeto X (chamado A, origem 'tarefa' no inventário) → abre uma regra (ou grupo) que usa X (chamado B)
  createRegra/createObjeto → dependenciasCandidatas (endereços origem/destino e serviços; membros do grupo; nome exato)
  → criar_chamado (uma transação: B + tarefa_dependencias B→A + objeto + religação) ← { taskId, numero, bloqueado }
  → e-mail à Administradora SEM o script, com "depende do chamado #A (criação do objeto X)…" e o link
Lista: cadeado em B (bloqueado). Detalhe de B (todos): aviso com a frase e o link; Pai e Admin do cliente: bloco do script sem
  o texto e Copiar desabilitado; Select sem Concluído. get de B nunca traz script/script_formato.
updateStatus(B, concluido) → mudar_status_chamado → IS409 → 409 dependencia_pendente (nada muda)
updateStatus(A, concluido) → evento 'desbloqueada' em B → e-mail "Chamado #B liberado" ao responsável de B (ou aos
  usuários da Administradora com email_tarefas), sem script, 10 min por chamado → B mostra o script
Reabrir A → B volta a ficar bloqueado (calculado)
updateStatus(A, cancelado) → cancelamento em cascata (fluxo 30): B é cancelado junto (até a 021: aguardando_cliente +
  evento 'cancelada')
Cliente pede de novo o mesmo nome (sem diferenciar maiúsculas, mesmo espaço e localidade) = chamado C → B passa a depender de C
  (evento 'religada'; aguardando_cliente → em_andamento). Desde a 021, só para os chamados que já estavam em
  aguardando_cliente por um objeto cancelado antes dela
delete(A) com dependentes → 409 tem_dependentes
Chamados de antes da 018: npm run cripto -- dependencias [--aplicar]
```

## 27. Novo objeto sem sair da regra (T1 fase 3)
```
Enviar regra (localidade escolhida) → botão "Novo objeto" ao lado de Endereço de origem / Endereço de destino / Serviço
  (ou "Criar novo objeto" na mensagem "Objeto não encontrado" da lista, ou abaixo do campo; antes abria Enviar objeto em outra aba)
  → NovoObjetoPainel (Sheet à direita; tela cheia no celular com "Voltar à regra") → ObjetoForm (o mesmo de Enviar objeto)
     localidade da regra (fixa) · tipo sugerido: endereço → IP/sub-rede, serviço → Serviço (pode trocar para os 6)
     · nome = o texto da pesquisa do campo (último item, aparado; vazio sem texto)
     O estado da regra fica no reducer da página: abrir, fechar ou enviar pelo painel não mexe nele. Fechar com alterações
     = "Descartar o novo objeto?". Esc fecha; o foco volta a quem abriu.
  enviar → POST /api/tasks {type:'createObjeto', …} (o mesmo da página) ← { taskId, numero }
     → objeto entra na lista em cache com pendente (setQueryData) + invalida os objetos da localidade
     → painel fecha, toast "Objeto enviado: chamado #N", foco no campo que abriu
     → cabe no campo (endereço/grupo de endereços nos endereços, MAC só na origem, serviço/grupo de serviços no Serviço)?
         sim: selecionado no campo, com o selo "Pendente – chamado #N" (o nome sai do texto pendente)
         não: "Objeto criado. Ele já pode ser escolhido no campo Endereço | Endereço de origem | Serviço."
Enviar a regra → createRegra → criar_chamado grava a dependência (fluxo 26) ← { numero, bloqueado, dependencias: [{ id, numero }] }
  → "Regra enviada (#M). Ela fica bloqueada até o chamado #N ser concluído."  = dois chamados vinculados
objetos.list: pendente { tarefaId, numero, status } em todo objeto de chamado não concluído (sugestões e chips de endereço,
  serviço e membros de grupo), dica "A regra ficará bloqueada até este chamado ser concluído."
```
"Vinculado à regra" (⚠ decisão da fase 3): a especificação fala em vínculo já no envio do objeto, mas a regra ainda não existe
nesse momento. O vínculo é a dependência gravada quando a regra é enviada. Se a pessoa desistir da regra, o chamado do objeto
fica sozinho, como qualquer outro chamado de objeto.

## 28. Log e status da regra (migration 019)
```
Enviar regra → seção Ação: "Registrar todo o tráfego" (desligado) e "Regra habilitada" (ligado), com a ajuda de cada um
  enviar → createRegra { ..., logTodo, habilitada } → script com set logtraffic all|utm e set status enable|disable (sempre,
  depois de set nat e antes de set comment) → tasks.log_trafego / tasks.habilitada → e-mail com "Log" e "Status da regra"
Lista: regra com habilitada = false → selo "Criada desabilitada" (tabela e cards)
Detalhe: "Log: Todas as sessões | Eventos de segurança" e "Status da regra: Habilitada | Desabilitada" (antigos: sem os campos)
```

## 29. Marcador de auditoria no script (migration 020)
```
Enviar regra / Enviar objeto / painel Novo objeto → campo Comentário (maxLength 1000 / 235, contador) com a ajuda
  "O identificador ISendIt#<nº do chamado> é adicionado automaticamente ao final do comentário no script."
  texto com ISendIt# (qualquer caixa) ou acima do limite (contado escapado) → erro no campo enquanto digita, envio bloqueado
  enviar → createRegra / createObjeto
    → schema (400 validacao "O comentário não pode conter ISendIt#.") → acesso (404) → inventário/nome (409/400)
    → reservar_numero_chamado(Administradora)   ← só depois de toda validação: um erro não gasta número
    → script com set comment "<texto> | ISendIt#<nº>" (ou "ISendIt#<nº>") → paraGravar (com numero)
    → criar_chamado (grava o numero reservado; o servidor confere o devolvido) → e-mail com o script
  ← { numero } = o número da lista, do detalhe e do marcador
Falha depois da reserva = número sem chamado (buraco na sequência). Chamados antigos não mudam.
```

## 30. Cancelamento em cascata (migration 021)
```
Detalhe de um chamado de objeto não concluído → get devolve cascata (dependentes_em_cascata: a cadeia inteira, sem repetir)
Select de status → Cancelado → diálogo (Administradora: com comentário; Admin do cliente: "Cancelar o chamado #N?")
  com cascata: alerta destrutivo "Os chamados #11 e #12 dependem deste objeto e também serão cancelados." (#N = links)
  → POST /api/tasks {type:'updateStatus', taskId, status:'cancelado'} (exige responsável no chamado cancelado, 015)
    → mudar_status_chamado (uma transação): o chamado + objetos dele fora do inventário
       + para cada chamado de dependentes_em_cascata (travados em ordem de id), ainda aberto/em andamento/aguardando:
         status cancelado, objetos dele fora do inventário, evento 'cancelada_cascata' (via = de quem dependia direto),
         conversa nova para o outro lado
  ← { ..., canceladosEmCascata: [{ id, numero, statusAnterior }] } → as linhas viram Cancelado na hora; listas, detalhes e
     conversas invalidados
  → e-mail "Chamado #N cancelado" por cascateado (waitUntil, sem script, forçado): cliente (email_mensagens) + responsável
     (ou a Administradora com email_tarefas), sem repetir endereço
Conversa do cascateado: "Cancelado automaticamente porque o chamado #10 (objeto X), do qual este dependia, foi cancelado."
Concluídos e já cancelados não mudam nem propagam. Reabrir o objeto não reabre nada.
```

## 31. Segurança da conta (migration 022)
```
Login → limitesDoLogin (HMAC do e-mail e do IP) → registrar_tentativas ANTES do bcrypt
  estourou → 429 muitas_tentativas { segundos } (mesmo com a senha certa; igual para conta que não existe)
  acertou → liberar_tentativas (zera as da pessoa, devolve 1 na do IP) → evento 'login' (segundo plano) → sessão
Configurações > Segurança (?aba=seguranca; todos os papéis e perfis; com a conta inativa, abaixo das Preferências)
  Senha → Trocar senha → changePassword (senha atual: 10 erros em 15 min; nova: 8+ e um caractere especial)
    → outras sessões caem → evento 'senha_alterada' + e-mail "Sua senha do iSendIt foi alterada"
    ← token novo → trocarToken ANTES de invalidar a atividade (com o antigo, 401 deslogaria)
  Sessões → Sair dos outros dispositivos → AlertDialog → encerrarOutrasSessoes → sessao_versao + 1 ← token novo
  Atividade recente → atividadeSeguranca (10 últimos da própria pessoa; 90 dias)
Esqueci a senha → link → setNewPassword → evento 'senha_redefinida' + o mesmo e-mail
Convite aceito → evento 'login' (sem e-mail)
```

## 32. Verificação em duas etapas (migration 022)
```
Notificação: me.usuario.mfa.ativa = false → bolinha âmbar em Configurações (menu, recolhido, gaveta) e na aba Segurança;
  não dá para dispensar, some só ao ativar
Ativar: Segurança > Ativar → (1) senha → mfaIniciar ← { segredo, otpauth } (segredo pendente, cifrado)
  → (2) QR desenhado no navegador (ou o segredo digitado, ou o link otpauth:// no celular) + código do app → mfaConfirmar
     → mfa_ativar (só se o segredo ainda é o lido) ← { codigos, token } → trocarToken ANTES de invalidar o me
  → (3) 10 códigos de recuperação: Copiar / Baixar .txt → "Guardei os códigos" → Concluir (não fecha antes)
  outras sessões caem; evento e e-mail
Login: login ← { mfa: true, desafio } (5 min; só no estado da página) → código do app (envia sozinho com 6 dígitos) ou de
  recuperação → loginMfa ← resposta do login → sessão
  código errado ou já usado: erro no campo · desafio vencido: volta para a senha com o aviso · 6º erro: 429 por 15 min
Desativar / Gerar novos códigos: senha + código
Perdeu o celular e os códigos: Admin → Usuários (ou Clientes > Acesso) → menu da pessoa → "Desligar verificação em duas
  etapas" → mfaResetUsuario → sessões caem, e-mail para a pessoa. Proprietário da Administradora: npm run cripto -- desativar-mfa
Redefinir a senha pelo e-mail NÃO desliga: o código continua sendo pedido
```

## 33. NAT: IP pool, VIP e Central NAT (migration 023)
```
Importação: show firewall vip / vipgrp / ippool entram no TXT → importar_config_nat (+ localidades.central_nat)
  central-nat enable em system settings → true; TXT novo sem a linha → false; TXT antigo → null (e os VIPs e pools saem)
Enviar regra → seção NAT (só Permitir): Sem NAT | NAT com IP da interface de saída | NAT com IP pool (escolhe o pool)
  centralNat true: aviso "Este firewall usa Central NAT…", a regra segue sem NAT · null: só o IP pool fica desabilitado
  Destino: VIPs e grupos com o selo VIP; os escolhidos aparecem abaixo com o IP externo → interno
    VIP de uma interface que não serve para a origem → erro no campo e envio bloqueado (conferido de novo ao trocar a origem)
  enviar → createRegra { ..., nat, natPool } → 400 nat_indisponivel | objeto_inexistente | vip_interface
    → script com set ippool enable / set poolname → tasks.nat_info cifrado
Pedir VIP ou IP pool: Enviar objeto (grupo NAT) ou "Novo objeto" no Destino e no IP pool da regra (fluxo 27)
  VIP: a porta interna acompanha a externa até ser editada · pool: overload ou one-to-one
  → createObjeto { formType: 'vip' | 'ippool' } → config firewall vip | ippool → inventário com o selo Pendente
  A regra que usa o objeto fica bloqueada até ele ser concluído; cancelar o objeto cancela a regra (fluxos 26 e 30)
```

## 34. VPN na importação (T2 fase 1, migration 024)
```
Comandos novos no TXT: show vpn ipsec phase1-interface | grep edit (e phase2-interface)
Importar config → o navegador apaga as linhas set psksecret… do texto (removerPsk) → POST import
  → parser: nomes de phase1/phase2, túneis (tipo vpn), alias e IP de cada WAN das zonas SD-WAN
  → importar_config_vpn (vpn_nomes sempre; detalhes nas zonas SD-WAN; túnel de chamado aberto fica se não veio no arquivo)
  ← contagem com tuneis e nomesVpn · painel da localidade: "VPNs: importadas" (antes: "reimporte com os comandos novos")
Selo VPN nas interfaces (regra, VIP, seção Interfaces). Túnel de chamado aberto: + "Pendente – chamado #N", sem renomear nem
  excluir (409 interface_de_chamado na API)
```

## 35. Pedido de VPN IPsec (T2 fases 2 e 3)
```
Cliente: menu VPN IPsec (/vpn) → localidade → nome (verificarNome espaco 'vpn', com gerarRegras) → WAN (membros das zonas
  SD-WAN, sem túneis; nenhuma = envio bloqueado) → redes locais e remotas (só sub-redes; sobreposição avisada na hora) → peer
  → criptografia (recolhida, com padrões) → regras _OUT/_IN e serviços (ALL) → enviar
  sem vpnImportada: aviso, não bloqueia · não há campo de chave pré-compartilhada
  Novo objeto (redes, serviços): o mesmo painel da regra (fluxo 27); a VPN fica bloqueada até o chamado dele ser concluído
POST /api/tasks {type:'createVpn', …} → schema (chaves desconhecidas, como uma PSK, são descartadas) → acesso
  → inventário atual → nome livre → WAN, redes, sobreposição, peer, seletores
  → reservar_numero_chamado → buildVpnScript (PSK pendente) → criar_chamado (chamado + dependências + túnel no inventário)
  → e-mail à Administradora com o script sem a chave (bloqueado: sem o script)
Regra ou VIP que usa o túnel: bloqueado até a VPN ser concluída; cancelar a VPN cancela os dois e tira o túnel
```

## 36. Chave da VPN e parâmetros para o peer (T2 fase 4)
```
Detalhe do chamado de VPN → vpnInfo em grupos (Identificação, Lado local, Lado remoto, Criptografia, Regras de firewall)
Script (Administradora e Admin do cliente; bloqueado: sem script e sem campo de chave)
  Copiar desabilitado, com o motivo ao lado, até a chave valer (16 a 128, ASCII visível sem espaço ? " \)
  digitar, ou Gerar chave forte (crypto.getRandomValues) → Copiar chave (para mandar ao outro lado)
  Copiar → inserirPsk troca a linha pendente só no texto copiado → "Script copiado com a chave"; a tela não muda
  a chave vive no useState: resiste à aba Conversa e à troca de status; some ao fechar o painel ou trocar de chamado
Parâmetros para o peer (todos que veem o chamado, mesmo bloqueado) → Copiar parâmetros
  do ponto de vista do outro lado (redes e seletores invertidos), sem nomes internos e sem a chave
Nenhuma requisição leva a chave: não há ação da API para ela.
```

## 37. Pedir com IA: da frase ao pedido (migration 025, fases 3 a 5)
```
Menu Pedir com IA (só com me.ia.ativa) → /pedir-com-ia → localidade (uma só: já escolhida) → conversa na tela inteira
  escreve e envia → senhas e chaves saem no navegador → POST /api/tasks {type:'conversarIa', localidade, conversaId?, mensagem,
    formularioIntocado}
    → servidor mascara, a IA diz o tipo e separa em campos, o servidor acha os objetos (docs/api.md)
  ← tipo reconhecido → "Entendi: uma VPN IPsec." → o formulário do tipo entra ao lado (celular: aba), já preenchido
     → formulário: aplicarIa (sai o que veio dos termos removidos, entra o achado exato; o que a pessoa pôs fica)
     → conversa: o que preencheu e tirou, avisos, perguntas com botões, não encontrados, o que não usou e o próximo passo
  indefinido → botões com os tipos, sem formulário · fora / dúvida → explicação, sem formulário
  outro tipo no meio → formulário vazio: troca · preenchido: Trocar | Continuar | Pedir sem sair (objeto numa regra ou VPN)
     Trocar e "Não é isso" → conversarIa { interpretarComo: { tipo, modo: 'trocar' } }; o rascunho do anterior fica guardado
  "Pedir objeto novo" → NovoObjetoPainel com tipo, valores e nome → createObjeto { ..., conversaIa, conversaContinua: true }
     → entra no campo, Pendente (o pedido que o usa fica bloqueado até ele ser concluído)
  clicar numa opção → preenche sem chamar a IA → "Lembrar que X é Y" → salvarApelidoIa, só com o clique
  "sim" / "pode criar" → não vai para a IA e não cria nada: "Confira ao lado e clique em Criar tarefa."
Criar tarefa (o botão do formulário) → createRegra | createObjeto | createVpn { ..., conversaIa }
  → o formulário sai, a conversa volta à tela inteira com "Tarefa criada: chamado #N"
Trocar de localidade ou Recomeçar com algo preenchido → confirmação; a resposta que ainda estava a caminho é descartada
```

## 38. Pedir com IA: internet, erros e desligamento
```
"internet" → conferirInterface na mudança → fica no estado enquanto o termo estiver no campo
  → aviso ao lado da interface daquele lado (destaque se vazia ou any), mesmo já preenchida; não impede Criar tarefa
  → some quando o termo sai: "Nenhuma destas", correção na conversa, chip removido, outra localidade ou envio
Erro da conversa → bolha com a mensagem do servidor; o texto volta ao campo; o formulário continua
  sem formulário na tela (cota, limite, indisponível, ou duas não entendidas seguidas) → botões que abrem cada formulário sem a IA
  ia_limite: a hora em que volta · ia_cota: envio desabilitado até recarregar · conversa_longa / 404: a próxima mensagem começa
  outra conversa, com o formulário como está · ia_desativada: relê o me, some do menu e mostra o aviso, sem perder o formulário
```
