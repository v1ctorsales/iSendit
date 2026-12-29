# Deploy: Pedir com IA (migration 025)

O cliente escreve o pedido, a IA separa a frase em campos e o formulário de regra, objeto ou VPN entra preenchido (`/pedir-com-ia`). Desligado por
padrão: a Administradora liga por cliente. O que mudou: `docs/api.md` ("Pedir com IA"), fluxos 37 e 38 em `docs/fluxos.md`,
`docs/frontend.md`, `docs/cripto.md`, `docs/schema-atual.md`. Pré-requisito: 010 a 024 já no banco.
As fases 4 (objeto e VPN) e 5 (formulário que aparece) **não têm migration nem variável nova**: vale a mesma 025.

## Ordem

1. **Provedor.** Um dos dois:
   - **Groq**, plano gratuito: uma chave só para o iSendIt e, em Data Controls, **Zero Data Retention** ligado.
   - **Gemini**: chave de um projeto **com faturamento ativo** e limite de gasto. No nível gratuito o Google usa os textos para
     melhorar os produtos.
2. **025 no SQL Editor** (`supabase/migrations/025_pedir_com_ia.sql`): a prévia do topo (só leitura), a migration inteira (`begin` …
   `commit`) e a conferência do fim. É compatível com o código no ar e **tem que entrar antes do deploy**.
3. **Variáveis**, na Vercel (nos ambientes em que o recurso vai funcionar; o `vercel dev` lê as do Development) e no `.env.local`:
   - Groq: `IA_PROVEDOR=groq` e `GROQ_API_KEY`;
   - Gemini: `IA_PROVEDOR=gemini`, `GEMINI_API_KEY` e `GEMINI_FATURAMENTO_ATIVO=sim`.

   Sem elas o recurso fica escondido e o resto funciona. Nunca com o prefixo `VITE_`. Opcionais: `IA_MODELO`, `IA_LIMITE_DIA`
   (total por dia) e `IA_LIMITE_DIA_CLIENTE`.
4. **Avaliar e testar.** `npm run ia:avaliar` uma vez (gasta de 52 a 60 chamadas, quase toda a cota do dia no Groq; `-- regra`, `-- vpn`… roda uma
   parte; nenhuma linha `GRAVE`), e o roteiro abaixo no
   `vercel dev`, com um cliente e uma localidade de teste.
5. **Deploy**, e ligar para um cliente de teste (Configurações > Clientes > Gerenciar > Geral). Ninguém vem ligado.
6. **Desligar tudo**: tirar `IA_PROVEDOR` e fazer um deploy. **Trocar de provedor**: pôr as variáveis do novo (Claude:
   `IA_PROVEDOR=anthropic` e `ANTHROPIC_API_KEY`), pôr limite de gasto na conta dele, avisar as Administradoras do novo suboperador e
   só então fazer o deploy. A confirmação ao ligar passa a mostrar o provedor novo, mas quem já ligou não confirma de novo.
7. **Uso**, só números:

   ```sql
   select (c.created_at at time zone 'America/Sao_Paulo')::date as dia, e.nome as cliente, c.provedor,
          count(*) as conversas, sum(c.mensagens) as mensagens,
          sum(c.tokens_entrada) as tokens_entrada, sum(c.tokens_saida) as tokens_saida
     from public.ia_conversas c
     join public.empresas e on e.uuid = c.empresa_uuid
    where c.created_at > now() - interval '30 days'
    group by 1, 2, 3
    order by 1 desc, 5 desc;
   ```

   O dia é o do início da conversa, e o provedor é o que respondeu por último.

## Roteiro de teste

> **O banco do `vercel dev` é o de produção.** Use só um cliente e uma localidade de teste, já importada, e siga a limpeza no fim.
> Não escreva senhas nem dados reais nas mensagens.

Preparação: a Administradora numa janela e o Admin do cliente em outra (anônima). Troque os nomes abaixo pelos da localidade.

1. **Desligado:** no cliente, o menu não tem Pedir com IA. Abrir `/pedir-com-ia` pelo endereço mostra "A sua administradora ainda não
   ligou este recurso" e o botão para Enviar regra.
2. **Ligar com o cliente logado:** a Administradora liga (a confirmação diz o provedor). No cliente, recarregue: o item aparece, o
   primeiro do menu.
3. **Início:** sem localidade, o campo de mensagem está desabilitado e diz por quê. Escolha a localidade. Um exemplo clicado entra no
   campo sem enviar.
4. **Pedido completo numa frase:** "libera o HTTPS da LAN para o SRV-1, saindo da port1 para a port2". Os campos se preenchem com o
   destaque breve, o nome é sugerido, o formulário entra ao lado e a conversa diz que a regra está pronta.
5. **Termo com várias opções:** "libera o acesso ao servidor". Escolha um botão: o campo se preenche e os outros botões somem. Clique em
   "Lembrar que…".
6. **Apelido usado:** Recomeçar, repita o termo: "pelo apelido…". Em **Apelidos**, ele aparece; exclua e confira.
7. **IP sem objeto:** peça acesso a um IP que não existe. "Pedir objeto novo" abre o painel com o IP preenchido. Envie: o objeto entra no
   campo com o selo Pendente.
8. **Correção:** "na verdade a origem é a DMZ". Sai o que veio do termo antigo e entra o novo. O que você preencheu à mão fica.
9. **"Qualquer origem":** o aviso âmbar diz que libera para qualquer endereço.
10. **Internet:** "libera a LAN para a internet". A IA oferece `all`, e o campo da interface de destino mostra "Confira se esta é a
    interface que sai para a internet…", mesmo já preenchido, com destaque se estiver vazio ou em `any`. Tire o `all` do destino: o aviso
    some. Ele nunca impede Criar tarefa.
11. **"pode criar":** nada é criado, só "Confira ao lado e clique em Criar tarefa." Clique no botão: o formulário sai e a conversa
    recomeça na tela inteira, com o link do chamado.
12. **Selo:** nos dois lados, o detalhe do chamado tem "Criada com IA" acima do pedido original do cliente. A lista não mostra o selo.
13. **Sair:** com a conversa aberta, clique em Tarefas e depois recarregue a página: os dois avisam antes.
14. **Cota esgotada:** com `IA_LIMITE_DIA=1` (e o `vercel dev` reiniciado), a segunda mensagem mostra o aviso na conversa, o texto volta
    ao campo e o envio fica desabilitado. Termine pelo formulário. Tire a variável depois.
15. **Desligar com o cliente no meio:** a Administradora desliga; na próxima mensagem, o aviso aparece e o formulário continua como estava.
16. **Aba Rede:** nenhuma chamada do navegador vai para o provedor, só para `/api`.
17. **Celular, inglês e teclado:** repita o 5 e o 10 em 375 px (as abas Conversa e Regra só aparecem depois do pedido), em inglês e só com o teclado.

### Tipos de pedido e formulário que aparece (fases 4 e 5)

Localidade importada com `fortigate-teste-ia.txt`, menos nos itens 5 a 7, que usam a importada com `fortigate-teste-ia-vpn.txt`.

1. **Um pedido de cada tipo** (regra, objeto, VPN): a conversa começa na tela inteira e o formulário certo entra ao lado.
2. "libera o RDP do PC-FINANCEIRO pro 10.30.0.77": é regra, e o IP que não existe se pede pelo painel.
3. "cria um serviço na porta 8443": pergunta TCP ou UDP e avisa que o `APP-FISCAL` já tem essa porta em TCP.
4. "publica o SRV-FISCAL na internet pela 443": vira VIP e pede o IP externo.
5. **VPN:** "quero uma VPN com a filial de Campinas, o IP deles é 192.0.2.10, a rede deles é 192.168.50.0/24 e a nossa é a REDE-INTERNA".
   Na localidade do `fortigate-teste-ia.txt`, que não tem SD-WAN, a mesma frase avisa logo que não dá para pedir a VPN ali.
6. **A mesma, com 192.168.60.0/24**, que não existe no inventário: peça o objeto pelo painel, crie a VPN e veja o chamado dela bloqueado.
7. **Segredo:** cole "phase1: 3DES-SHA1, group 2, lifetime 28800, pre-shared key: Teste-123456" (chave inventada). Nenhuma criptografia
   inválida é preenchida, e a chave vira `[SEGREDO]`. Na aba Rede, abra o pedido: a chave não saiu do navegador.
8. **Mudar de ideia:** comece uma regra, peça uma VPN, troque e volte. O que estava na regra continua lá.
9. **`IA_LIMITE_DIA=1`** (e o `vercel dev` reiniciado): a segunda mensagem oferece os formulários, que funcionam sem a IA.
10. **Na Administradora:** o selo e o pedido original num chamado de objeto e num de VPN.
11. **O que não foi usado:** cite um grupo do inventário fora de contexto. O aviso "Não usei no formulário" aparece na conversa e, no
    celular, também na aba do formulário; some ao pôr o grupo no campo ou ao dispensar, e não impede Criar tarefa.

**Limpeza:** cancele os chamados de teste, exclua os apelidos e desligue o recurso do cliente de teste.

## Conferência depois do deploy

```sql
select ia_ativa, count(*) from public.empresas where destinataria is not true group by 1;
select count(*) from public.tasks where ia_pedido is not null and ia_pedido not like 'enc:v%';  -- esperado: 0
```

E `npm run cripto -- verificar`.

## Reverter

Para só desligar, siga o passo 6. Voltando o deploy anterior, a 025 pode ficar. Para tirar também o banco, com o código novo fora do ar,
siga o bloco REVERSÃO no fim da migration: perde o selo, os pedidos originais e os apelidos; os chamados ficam.
