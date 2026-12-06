# Deploy: T0, inventário do FortiGate (migration 016, fases 1 a 3)

Migration `supabase/migrations/016_t0_inventario.sql` e o código da branch `feat/t0`. **Nenhuma variável de ambiente nova.**
O que mudou: `docs/api.md` (import T0, `inventarioStatus`, `verificarNome`, regra só com o inventário, objetos MAC/serviço/grupo
de serviços, nome de objeto único), `docs/fluxos.md` (fluxos 22, 23 e 24), `docs/frontend.md`, `docs/cripto.md`,
`docs/schema-atual.md`, `docs/dados.md` e a seção 4 do `CLAUDE.md`.

Pré-requisito: 010 a 015 já no banco.

## O que muda para quem usa

- **Administradora:** a importação lê também SD-WAN, serviços, grupos de serviço, usuários locais (sem senha nem credencial
  nenhuma), grupos de usuário e os nomes das regras. Os comandos do console mudaram (abaixo e em Importar config > ajuda).
- **Cliente, Enviar regra:** só aceita o que existe no inventário da localidade (interfaces, endereços, serviços com o nome
  exato, usuários e grupos); nome de regra único. **Uma localidade importada antes da 016 não tem serviços: até ser
  reimportada com os comandos novos, não dá para abrir regra nova nela** (409 `inventario_desatualizado`, aviso âmbar no
  formulário e no painel da localidade).
- **Cliente, Enviar objeto:** três tipos novos (MAC, Serviço, Grupo de serviços); nome de objeto único sem diferenciar
  maiúsculas no espaço (endereço ou serviço); membros de grupo só do inventário.
- Serviços **não** são mais convertidos para MAIÚSCULAS (contrato antigo); `virtual-wan-link` só aparece se veio da importação
  ou foi cadastrado; zonas e zonas SD-WAN têm selo e mostram os membros.

## Ordem

1. **A prévia** do topo da 016 (só leitura): o índice `objetos_empresa_localidade_nome_hash_key` existe, o CHECK de
   `tasks.type` é o `tasks_type_check` e nenhuma coluna nova existe ainda.
2. **A 016 inteira** (`begin` … `commit`) e a conferência do fim (colunas, índice novo, CHECKs validados, funções com
   `security_definer = false` e só a `service_role` executando). O código no ar continua funcionando (colunas com default ou
   nullable, CHECKs mais largos, `importar_config_cifrado` com o mesmo contrato).
   *(Já aplicada em 12/2026: confira só a conferência do fim.)*
3. **O deploy.** Deploy sem a 016 = import, lista de interfaces e objetos dão 500 (colunas `categoria`/`tipo`/`membros` não
   existem).
4. **Avisar as Administradoras** (antes ou junto do deploy): reimportar cada localidade com os comandos novos; até lá, os
   clientes não abrem regra nova naquela localidade (objetos continuam liberados). Texto sugerido:
   > Atualizamos a importação do FortiGate. Para continuar abrindo regras, reimporte cada localidade em Configurações >
   > Clientes > localidade > Importar config, com os comandos novos (o botão de ajuda mostra e copia). Senhas e credenciais
   > dos usuários não são lidas nem guardadas.

   Comandos (`src/config/fortigate.js`, `SCRIPT_EXPORTACAO`):
   ```
   config system console
   set output standard
   end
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
   config system console
   set output more
   end
   ```
5. **Teste em produção** (uma Administradora de teste com um cliente e uma localidade de teste; apague no fim):
   - **Importar:** o quadro mostra zonas, SD-WAN, interfaces, endereços, grupos, serviços, grupos de serviço, usuários, grupos
     de usuário e nomes de regras; "Última importação" com a data. No SQL Editor, `objetos.info` e `interfaces.membros` de
     usuários/zonas estão como `enc:v…` e nenhuma senha aparece (`select count(*) from objetos where categoria = 'usuario'`
     só conta; nada para ler em claro).
   - **Seção Interfaces:** selo Zona e SD-WAN com os membros no tooltip.
   - **Enviar regra (cliente):** só o inventário; serviço com o nome exato; MAC fora do destino; nome repetido (da lista
     importada, em outra caixa) bloqueia; uma localidade ainda não reimportada mostra o aviso âmbar.
   - **Enviar objeto, cada tipo novo:** MAC com dois endereços (um `AA-BB-…`), serviço TCP com várias faixas e origem, UDP,
     ICMP com tipo, IP 47 e um grupo de serviços. Em cada chamado, a Administradora copia o script e confere a sintaxe (num
     FortiGate de laboratório 7.4, se houver: cole e confira com `show firewall address <nome>` / `show firewall service
     custom <nome>` / `show firewall service group <nome>`).
   - **Nome repetido:** serviço `dns` com o serviço `DNS` importado = bloqueado; endereço `Dns` com o endereço `DNS` = bloqueado;
     serviço com o nome de um endereço que só existe como endereço = aceito.
   - **Usar o serviço criado** numa regra (com o chamado do serviço ainda aberto): aparece no autocompletar e a regra é aceita.
   - **Cancelar** o chamado de um serviço (com responsável): o serviço some do autocompletar da regra e o nome volta a ficar livre.
   - **Reimportar** um config que já tem o MAC pedido: um objeto só, agora da importação.
   - E-mail de chamado novo: assunto com o tipo ("Serviço", "MAC Address", "Grupo de Serviços") e os campos do tipo.
   - Tudo em pt-BR e en, em 375 px e 1280 px, tema claro e escuro.

## Reversão

- Volte o deploy: o código anterior ignora as colunas novas. Chamados `mac`/`servico`/`grupoServico` aparecem como tipo
  desconhecido no front antigo (o script continua lá); objetos de serviço e de usuário no inventário aparecem no autocompletar
  antigo como endereços (inofensivo, mas confuso: se isso incomodar, use a reversão da migration).
- Para desfazer a 016: o bloco "Reversão" comentado no fim do arquivo (apaga serviços, usuários, membros de zona e nomes de
  regras; só com o código da T0 fora do ar).
