# Modelo de dados (Supabase / Postgres)

**Não há migrations, SQL ou tipos no repositório.** O schema abaixo foi inferido de todos os `select`/`insert`/`update` do código. Antes de migrar, confirme no painel do Supabase (tipos reais, constraints, RLS, índices).

## Tabelas

### `empresas` (tenant **e** usuário de login ao mesmo tempo)
| Coluna | Tipo provável | Uso |
|---|---|---|
| `uuid` | uuid (PK) | id da empresa; vai para o localStorage e é enviado em todas as chamadas |
| `nome` | text | exibido nas tarefas e e-mails |
| `email` | text (único?) | **login** e destino dos e-mails de tarefa |
| `senha` | text | hash bcrypt (custo 10) |
| `destinataria` | bool | `true` = Pai (recebe tarefas), `false` = Filha (envia) |
| `empresaPai_uuid` | uuid → empresas.uuid | só nas filhas (camelCase com aspas no Postgres) |

Não há usuários individuais: uma empresa tem uma senha só. Não há cadastro; as contas são criadas à mão.

### `tasks` (chamados)
| Coluna | Tipo provável | Preenchido por | Observação |
|---|---|---|---|
| `id` | int/bigint PK | banco | |
| `created_at` | timestamptz | banco | |
| `status` | text | front manda `'aberto'` | `aberto | em_andamento | concluido | cancelado` (sem enum/check) |
| `type` | text | ambos | `regrafw | ip | fqdn | addressGroup` |
| `autor` | text | **fixo `'victor@teste.com'`** | lixo |
| `nome` | text | ambos | nome da regra/objeto |
| `descricao` | text | ambos | vira `set comment` |
| `observacao` | text | ambos | mensagem para quem executa |
| `localidade` | text | ambos | **nome** da localidade, não FK |
| `empresa_origem` / `empresa_destino` | text | ambos | nomes desnormalizados |
| `empresa_origem_uuid` / `empresa_destino_uuid` | uuid | ambos | filtros das listagens |
| `script` | text | ambos | **HTML** (`<span style>`, `&nbsp;`) |
| `porta` | text | regra | `"HTTPS,SSH"` |
| `nat` | int | regra | 0/1 |
| `acao` | int | regra | 1 = accept, 0 = deny |
| `interface_origem` / `interface_destino` | text | regra | |
| `objeto_origem` / `objeto_destino` / `user` / `grupo` | text | regra | listas com vírgula (`user` é palavra reservada no Postgres) |
| `ip` / `mascara` / `fqdn` / `membros` | text | objeto | `mascara` sem `/` |

Tabela larga e esparsa (colunas de regra e de objeto na mesma linha). Candidata a `tasks` + `payload jsonb` ou tabelas por tipo.

### `localidades`
| `nome` text | `empresa` uuid (pai) |
Provavelmente tem `id`. Unicidade (`nome`, `empresa`) checada só no update, via código.

### `interfaces`
| `nome` text (pode ser `"port1 (alias: WAN)"`) | `localidade` text (**nome**) | `empresa` uuid | `created_at` |
Inclui zonas importadas. O alias fica embutido no nome; deveria ser coluna própria.

### `objetos` (inventário de address / addrgrp por localidade)
| `id` | `nome` | `info` text (linha FortiOS: `set subnet 10.0.0.0 255.255.255.0`, `set fqdn x`, `set member a, b`, `set macaddr …`, `set start-ip … set end-ip …`) | `tipo` (`'origem/destino'` ou null) | `localidade` text (nome) | `empresa` uuid (pai) |

## Matriz CRUD (quem toca o quê)

| Rota | empresas | tasks | localidades | interfaces | objetos |
|---|---|---|---|---|---|
| handleAccount | R, U(senha) | | | | |
| sendFormFW | R | W | | | |
| sendFormData | R | W | | | R, W |
| getTasks / getTasksDestinataria | | R | | | |
| updateOrDeleteTask | | U, D | | | |
| getEmpresaInfo | R | | | | |
| getInterfaceOuLocalidade GET | | | R | R | |
| getInterfaceOuLocalidade POST (import) | | | | D, W | D, W |
| sendNewInterfaceOuLocalidade | | | W | W | |
| updateInterfaceOuLocalidade | | | R, U | R, U | |
| deleteInterfaceOuLocalidade | | | D | D | |
| handleObjects | | | | | R |

## Problemas de integridade
- As relações por **nome** fazem renomear uma localidade deixar interfaces, objetos e tarefas órfãos. Apagar uma localidade deixa os objetos órfãos.
- `empresa` em localidades/interfaces/objetos é sempre a **pai**. A filha só lê via `empresaPai`.
- Um objeto criado por tarefa entra em `objetos` **antes** de ser aplicado no firewall e **não sai** se a tarefa for cancelada. O próximo import sobrescreve tudo.
- `set member` tem dois formatos (`"a, b"` com aspas vindo do form, `a, b` vindo do import).
- Sem enum/check para status e tipo. Sem índices conhecidos.
- **RLS:** como o servidor usa a anon key, ou o RLS está desligado (e então **qualquer pessoa com a anon key lê `empresas.senha`** direto da API REST do Supabase), ou há policies permissivas. Verificar com prioridade.

## Proposta de schema alvo (referência)
```
empresas(id uuid pk, nome, tipo enum('pai','filha'), pai_id uuid fk null, plano, created_at)
usuarios(id uuid pk = auth.users.id, empresa_id fk, email, papel enum('admin','membro'))   -- Supabase Auth
localidades(id pk, empresa_id fk, nome, unique(empresa_id, nome), ultimo_import_em)
interfaces(id pk, localidade_id fk on delete cascade, nome, alias, is_zone bool, unique(localidade_id, nome))
objetos(id pk, localidade_id fk on delete cascade, nome, tipo enum('subnet','iprange','fqdn','mac','group'), valor jsonb, origem enum('import','tarefa'), unique(localidade_id, nome))
tarefas(id pk, created_at, origem_empresa_id fk, destino_empresa_id fk, localidade_id fk, autor_id fk usuarios,
        tipo enum('regra','ip','fqdn','addrgrp'), status enum(...), nome, descricao, observacao,
        payload jsonb, script text)  -- script em TEXTO PURO
tarefa_eventos(id, tarefa_id, autor_id, de_status, para_status, created_at)   -- histórico
```
Com RLS: o usuário vê linhas onde `empresa_id` é a sua ou a pai/filha relacionada.
