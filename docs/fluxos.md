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
Não há notificação para a filha quando o status muda (nem e-mail, nem badge).

## 11. Informações / Ajuda / Planos
- `Informacoes` → `POST getEmpresaInfo {uuid, destinataria}`: pai vê as filhas; filha vê a pai.
- `PageAjuda`: contatos fixos e lorem ipsum.
- `PagePlano` (`/signup`): preços fixos e WhatsApp. Não há fluxo de cadastro.
