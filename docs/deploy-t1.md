# Deploy: T1 (migrations 017 e 018, fases 1 a 3)

Migrations `supabase/migrations/017_t1.sql` e `018_dependencias.sql` e o código da branch `feat/t1`. **Nenhuma variável de
ambiente nova.** Especificação: `docs/especificacoes/entrega-t1.txt`.

Fases: **1** perfis de segurança na regra (017), **2** dependências entre chamados (018), **3** novo objeto sem sair da regra
(sem migration: usa a 018). As três vão juntas num deploy só.

## Resumo da ordem (as três fases)

1. **017** no SQL Editor (prévia, migration, conferência): seção "Ordem" da fase 1. Aplicada em 06/12/2026.
2. **018** no SQL Editor (prévia, migration, conferência): seção "Fase 2 > Ordem".
3. **Deploy** da `feat/t1` (sem a 017 a importação e o `inventarioStatus` dão 500; sem a 018 criar regra e objeto dá 500).
4. **Logo depois do deploy, o backfill das dependências**, com as variáveis de produção:
   ```
   npm run cripto -- dependencias            # prévia (só números de chamado e contagens), não grava
   npm run cripto -- dependencias --aplicar  # grava; rodar de novo não grava nada
   ```
5. **Reimportar as localidades com o TXT da T1, depois do deploy** (a importação nova só existe com o código novo). Sem
   reimportar, só os **perfis de segurança** ficam indisponíveis ("Reimporte esta localidade…"); as regras continuam saindo sem
   perfis, e as dependências e o Novo objeto funcionam. Avise as Administradoras (texto sugerido no passo 4 da fase 1).
6. **Teste em produção** (roteiro abaixo, "Teste em produção"), com a Administradora e o cliente de teste.

O que mudou na fase 1: `docs/api.md` (import, `inventarioStatus`, perfis no `createRegra`), `docs/fluxos.md` (fluxo 25),
`docs/frontend.md`, `docs/cripto.md`, `docs/schema-atual.md`, `docs/dados.md` e a seção 4 do `CLAUDE.md`.

Pré-requisito: 010 a 016 já no banco.

## O que muda para quem usa (fase 1)

- **Administradora:** a importação lê também o modo NGFW (`show system settings`) e os nomes dos perfis de segurança (Profile
  Groups, SSL/SSH, antivírus, Web Filter, DNS Filter, Application Control e IPS). Os comandos do console mudaram (abaixo e em
  Importar config > Como exportar). O painel da localidade mostra o modo NGFW.
- **Cliente, Enviar regra:** seção opcional **Perfis de segurança** (só com Permitir, só numa localidade `profile-based` com
  perfis importados). Uma localidade ainda não reimportada mostra "Reimporte esta localidade com os comandos novos para usar
  perfis de segurança."; a regra continua podendo ser enviada **sem** perfis (nada bloqueia como na T0).
- **Detalhe do chamado e e-mail:** os perfis aparecem nos detalhes; o script ganha as linhas `utm-status`/perfis.

## Ordem

1. **A prévia** do topo da 017 (só leitura): `objetos_categoria_check` com as 6 categorias da 016, `tarefa_mensagens_tipo_check`
   da 015 e nenhum outro CHECK em `tarefa_mensagens.tipo`, nenhuma coluna nova, `tarefa_dependencias` inexistente e `tasks.id`
   bigint.
2. **A 017 inteira** (`begin` … `commit`) e a conferência do fim (4 colunas, CHECKs e FKs validados, `tarefa_dependencias` com
   RLS e sem policies, índices, nada nos dados, as 3 funções de importação com `security_definer = false` e só a `service_role`
   executando). O código no ar continua funcionando (CHECKs mais largos, colunas nullable, tabela e função novas que ele não usa).
   **Depois da 017**, o `npm run cripto -- verificar` passa a ler `tasks.perfis` (está em `CAMPOS`); antes dela, ele falharia
   com o código novo.
3. **O deploy.** Deploy sem a 017 = a importação dá 500 (`importar_config_t1` não existe) e o `inventarioStatus` também
   (`ngfw_modo` não existe).
4. **Avisar as Administradoras** (junto do deploy; a reimportação só funciona **depois** dele): reimportar cada localidade com os comandos novos para liberar os
   perfis de segurança (até lá, as regras continuam saindo, só sem perfis). Texto sugerido:
   > Agora dá para pedir regras com perfis de segurança (antivírus, Web Filter, DNS Filter, Application Control, IPS ou um
   > Profile Group). Para liberar, reimporte cada localidade em Configurações > Clientes > localidade > Importar config, com os
   > comandos novos (Como exportar do FortiGate). Só os nomes dos perfis são lidos.

   Comandos (`src/config/fortigate.js`, `SCRIPT_EXPORTACAO`, igual ao item 1.1 da especificação):
   ```
   config system console
       set output standard
   end

   show system settings
   show system zone
   show system interface
   show system sdwan
   show firewall address
   show firewall addrgrp
   show firewall service custom
   show firewall service group
   show user local
   show user group
   show firewall policy | grep "set name"
   show firewall profile-group
   show firewall ssl-ssh-profile
   show antivirus profile
   show webfilter profile
   show dnsfilter profile
   show application list
   show ips sensor

   config system console
       set output more
   end
   ```
5. **Teste** (roteiro abaixo), em pt-BR e en, 375 px e 1280 px, tema claro e escuro.

## Roteiro de teste manual (fase 1)

Com o `vercel dev` (ou um preview) e a 017 aplicada. Uma Administradora de teste com um cliente e duas localidades de teste
(`LAB` e `LAB-POLICY`); apague no fim.

1. **Importar** `server/fortios/__fixtures__/config-t1.txt` em `LAB`: o quadro mostra, além das categorias da T0, Profile Groups 2,
   Perfis SSL/SSH 3, Antivírus 3, Web Filter 2, DNS Filter 2, Application Control 2, Sensores IPS 2 e "Modo NGFW: profile-based".
   No SQL Editor, `select categoria, count(*) from objetos where localidade = 'LAB' group by 1` mostra as 7 categorias novas e
   `select ngfw_modo from localidades where nome = 'LAB'` = `profile-based`; `objetos.nome`/`info` dos perfis em `enc:v…`.
2. Importar o `config-t0.txt` (sem `system settings`) numa localidade: aviso âmbar "O arquivo não trouxe show system settings…".
3. **`LAB-POLICY`:** o mesmo `config-t1.txt` com a linha `    set ngfw-mode policy-based` dentro de `config system settings`.
   O quadro e o painel da localidade mostram policy-based.
4. **Painel da localidade** (Administradora): a linha "Modo NGFW" em `LAB`, em `LAB-POLICY` e numa localidade ainda não
   reimportada ("ainda não lido · reimporte…").
5. **Enviar regra (cliente), `LAB`, perfis individuais flow:** ligar a seção pré-seleciona `certificate-inspection`; AV e Web
   Filter não mostram `AV_PROXY`/`WF_PROXY`; escolha AV `default` e IPS `IPS_SERVIDORES`; o resumo diz "2 perfis (flow)". Envie.
   No detalhe do chamado (Administradora e Admin do cliente): os perfis; o script tem, antes de `set nat`:
   ```
       set utm-status enable
       set inspection-mode flow
       set ssl-ssh-profile "certificate-inspection"
       set av-profile "default"
       set ips-sensor "IPS_SERVIDORES"
   ```
   O e-mail para a Administradora traz os perfis nos detalhes.
6. **Proxy:** modo proxy, AV `AV_PROXY` e Web `WF_PROXY` (selo "proxy"); voltar para flow limpa os dois com o aviso; de novo em
   proxy, envie: `set inspection-mode proxy` no script.
7. **Faltas:** só o SSL escolhido = "Falta: um perfil além do SSL/SSH"; sem SSL = "Falta: inspeção SSL/SSH" (foco no campo).
8. **Profile Group:** `PG_PADRAO`: o script tem só `set utm-status enable`, `set profile-type group` e
   `set profile-group "PG_PADRAO"` (sem `inspection-mode` nem `ssl-ssh-profile`).
9. **Negar:** com perfis escolhidos, trocar para Negar fecha a seção ("só valem para Permitir") e voltar para Permitir mostra a
   seção desligada. O payload não leva perfis. Pela API (`curl` com o token do cliente), `action: deny` + `perfis` = 400
   `perfis_deny`.
10. **`LAB-POLICY`:** a seção mostra "Este firewall está em modo NGFW policy-based. Perfis de segurança por regra ainda não são
    suportados." e a regra sai sem perfis. Pela API, com perfis = 400 `perfis_indisponiveis`.
11. **Localidade não reimportada:** aviso "Reimporte esta localidade…"; a regra sai sem perfis.
12. **Script no FortiGate de laboratório** (7.4, se houver): cole o script do passo 5, do 6 e do 8 e confira com
    `show firewall policy <id>`.

## Fase 2: dependência de objeto pendente (migration 018)

Pré-requisito: a 017 no banco (aplicada em 06/12/2026). **Nenhuma variável de ambiente nova.**

### O que muda para quem usa

- **Cliente:** uma regra (ou um grupo) que usa um objeto pedido num chamado ainda não concluído fica **bloqueada**: cadeado na
  lista e, no detalhe, "Este chamado depende do chamado #N (criação do objeto X), ainda não concluído…", com o link do chamado.
- **Administradora e Admin do cliente:** num chamado bloqueado, o script não aparece (nem pela API), o Copiar fica desabilitado
  com o motivo e "Concluído" não pode ser escolhido (409 `dependencia_pendente`). O e-mail de chamado novo vem sem o script.
- Concluir o objeto libera os dependentes (evento na conversa + e-mail "Chamado #N liberado" ao responsável ou, sem responsável,
  a quem tem o aviso de chamados novos). Cancelar o objeto põe os dependentes em Aguardando cliente, com aviso ao cliente; pedir
  de novo o mesmo nome religa os dependentes ao chamado novo.

### Ordem

1. **A prévia** do topo da 018 (só leitura): `tarefa_dependencias` existe, as duas colunas de `tarefa_mensagens` existem,
   `criar_chamado` ainda não existe e `mudar_status_chamado` existe.
2. **A 018 inteira** e a conferência do fim (as duas funções com `security_definer = false` e só a `service_role` executando).
   O código no ar continua funcionando: ele não grava dependências, então a `mudar_status_chamado` nova se comporta como a da 014.
3. **O deploy.** Deploy sem a 018 = criar regra e objeto dá 500 (`criar_chamado` não existe).
4. **Logo depois do deploy, o backfill** dos chamados abertos antes dele (que não têm dependências gravadas):
   ```
   npm run cripto -- dependencias            # prévia: chamados verificados e as dependências que faltam (só números)
   npm run cripto -- dependencias --aplicar  # grava; rodar de novo não grava nada
   ```
   Com as variáveis de produção (as mesmas `CRIPTO_*` e a service role). A saída só tem números de chamado e contagens.
5. **Teste** (roteiro abaixo), em pt-BR e en, 375 px e 1280 px, tema claro e escuro.

### Roteiro de teste manual (fase 2)

Na localidade `LAB` (importada na fase 1), com o cliente de teste (um Admin e um Analista) e a Administradora (um Admin e um
Analista). Defina um responsável em cada chamado antes de mudar o status.

1. **Objeto pendente:** o cliente pede o IP `T1-SRV` (chamado A). Depois, uma regra com `T1-SRV` no destino (chamado B). A lista
   mostra o cadeado em B (Administradora e cliente). O e-mail de B chega **sem** o script, com a frase e o link `#A`.
2. **Detalhe de B**, como Administradora (Admin e Analista) e como Admin do cliente: aviso âmbar com a frase e o link; seção
   Script com o bloco escuro, "O script fica disponível…" e o Copiar desabilitado (tooltip com o motivo; teclado alcança o
   motivo); lista Dependências com `#A` e o status. Como Analista do cliente: o aviso, sem a seção Script. Na aba Rede, a
   resposta de `tasks/get` de B **não tem** `script` nem `script_formato` em nenhum desses usuários.
3. **Concluir B:** "Concluído" aparece desabilitado com o motivo. Pela API (`updateStatus` com `concluido`): 409
   `dependencia_pendente`, nada muda. Os outros status mudam normalmente.
4. **Detalhe de A:** lista "Chamados que dependem deste" com `#B`.
5. **Concluir A:** B perde o cadeado (até 1 min ou ao atualizar), a conversa de B mostra "O chamado #A … foi concluído…", e o
   responsável de B recebe "Chamado #B liberado" (sem o script). Sem responsável em B: quem tem o aviso de chamados novos recebe.
   O script de B aparece e o Copiar funciona.
6. **Reabrir A** (Em andamento): B volta a ficar bloqueado.
7. **Cancelar A:** B vai para Aguardando cliente (evento automático na conversa), ganha "O objeto T1-SRV foi cancelado (chamado
   #A)…", o cliente recebe o aviso por e-mail (mesmo dentro dos 10 min) e B continua bloqueado.
8. **Religar:** o cliente pede de novo o IP `t1-srv` (outra caixa) = chamado C. B passa a depender de C (evento "foi pedido de
   novo"), volta para Em andamento e a lista Dependências mostra `#C`. Um **serviço** chamado `T1-SRV` não religa (outro espaço).
9. **Grupo:** o cliente pede o IP `T1-SRV2` (D) e um grupo de endereços com `T1-SRV2` (E): E bloqueado com "…antes de aplicar
   este grupo". Uma regra com o grupo E (F) depende só de E.
10. **Apagar** (pela API, `tasks/delete` de A ou C com dependentes): 409 `tem_dependentes`.
11. **Backfill:** antes do passo 4 da ordem, num preview, um chamado de regra aberto que usa um objeto pendente aparece na prévia
    do `npm run cripto -- dependencias`.

### Reversão (fase 2)

Volte o deploy para o da fase 1 e rode o bloco "Reversão" comentado no fim da 018 (apaga a `criar_chamado` e recria a
`mudar_status_chamado` da 014). As linhas de `tarefa_dependencias` ficam (a fase 1 não as lê).

## Fase 3: novo objeto sem sair da regra

**Sem migration** (usa a `criar_chamado` da 018) e sem variável de ambiente nova. Nenhum contrato existente quebrou: o
`objetos.list` ganha o campo opcional `pendente` e `createRegra`/`createObjeto` ganham `dependencias` na resposta.

### O que muda para quem usa

- **Cliente, Enviar regra:** botão **Novo objeto** ao lado de Endereço de origem, Endereço de destino e Serviço. Ele (e a
  mensagem "Objeto não encontrado", que antes abria Enviar objeto numa aba nova) abre um painel com os 6 formulários de Enviar
  objeto, na localidade da regra, com o tipo sugerido pelo campo e o nome que estava na pesquisa. A regra não perde nada.
- O objeto enviado vira um chamado próprio e **já entra selecionado** no campo, com o selo **Pendente – chamado #N** (o selo
  aparece em todo objeto de chamado não concluído, nas sugestões e nos chips, inclusive nos membros de grupo em Enviar objeto).
- Enviar a regra com ele: "Regra enviada (#M). Ela fica bloqueada até o chamado #N ser concluído." (a dependência da fase 2).
- **Enviar objeto** continua igual (e aceita os links antigos `?localidade=&tipo=&nome=`).

### Roteiro de teste manual (fase 3)

Desktop (1280 px) e celular (375 px, ou DevTools no modo dispositivo), pt-BR e en, tema claro e escuro. Cliente de teste na
localidade `LAB`; a Administradora de teste em outra janela.

1. **Preencher metade da regra:** localidade `LAB`, interfaces, um endereço de origem, nome da regra e uma observação.
2. **Novo objeto pela busca vazia:** no Serviço, sem digitar nada, **Novo objeto**: o painel abre à direita (no celular, tela
   cheia com "Voltar à regra" no topo), tipo **Serviço**, nome vazio, localidade `LAB` só para leitura. Esc fecha; o foco volta
   ao botão. A regra está igual.
3. **Descartar:** abra de novo, digite um nome e tente fechar (X, Esc, clique fora ou "Voltar à regra"): "Descartar o novo
   objeto?". "Continuar editando" mantém; "Descartar" fecha sem mudar a regra.
4. **Pela mensagem "Objeto não encontrado":** no Serviço, digite `T1-WEB` (não existe): a lista mostra "Criar novo objeto";
   clique (ou, pelo teclado, Tab até o "Criar novo objeto" abaixo do campo): o painel abre com o nome `T1-WEB`.
5. **Criar o serviço:** TCP `8443`, enviar. Toast "Objeto enviado: chamado #N", o painel fecha, o foco volta ao campo Serviço e
   `T1-WEB` está selecionado com o selo **Pendente – chamado #N** (dica ao passar o mouse, focar ou tocar). O que foi
   preenchido na regra (passo 1) continua lá. O nome digitado sai do texto do campo.
6. **Tipo que não cabe:** pelo Serviço, troque para IP/sub-rede e envie: não seleciona e avisa "Objeto criado. Ele já pode ser
   escolhido no campo Endereço."; o objeto aparece com o selo nas sugestões do Endereço. Pelo destino, um MAC: "…no campo
   Endereço de origem.".
7. **Enviar a regra:** toast "Regra enviada (#M). Ela fica bloqueada até o chamado #N ser concluído.". Em Tarefas, os dois
   chamados (o do serviço e o da regra); a regra com o cadeado; o detalhe da regra lista a dependência `#N` e o do serviço
   lista `#M` em "Chamados que dependem deste".
8. **Concluir o objeto** (Administradora, com responsável): a regra perde o cadeado e o script aparece. No formulário de regra,
   `T1-WEB` não tem mais o selo.
9. **Desistir da regra:** crie um objeto pelo painel e saia da página sem enviar a regra: o chamado do objeto fica sozinho
   (aparece em Tarefas, sem dependentes).

## Teste em produção (depois do passo 5 do resumo)

Com a Administradora e o cliente de teste, numa localidade de teste reimportada com o TXT da T1 (apague no fim):
1. Importar: o quadro mostra os perfis e "Modo NGFW: profile-based".
2. Regra com perfis individuais: script com as linhas `utm-status`/perfis antes de `set nat`.
3. Novo objeto pela regra (fase 3, passos 2 a 7): dois chamados vinculados, a regra bloqueada, sem script no e-mail nem na
   aba Rede (`tasks/get`).
4. Concluir o objeto: a regra desbloqueia e o responsável recebe "Chamado #M liberado".
5. `npm run cripto -- verificar`: nada em texto puro.

## Reversão

- Fase 3: voltar o deploy para o da fase 2 basta (sem banco).
- Volte o deploy: o código da T0 ignora as colunas novas (perfis importados aparecem só no `objetos.list` sem filtro de
  categoria, que o front da T0 não usa para eles). O script dos chamados com perfis continua gravado.
- Para desfazer a 017: o bloco "Reversão" comentado no fim do arquivo (apaga perfis importados, modo NGFW, perfis das regras e
  as dependências; só com o código da T1 fora do ar).
