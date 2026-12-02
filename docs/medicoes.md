# Medições da API

Script: `scripts/medir-api.mjs` (só leituras; nunca cria, altera nem apaga dados).
Contas em `.env.local`: `MEDIR_EMAIL`/`MEDIR_SENHA` (Pai) e, se houver, `MEDIR_EMAIL_FILHA`/`MEDIR_SENHA_FILHA`.

```bash
# API nova (esta branch), com o vercel dev rodando em :3000
npm run medir

# API antiga (linha de base): rode o vercel dev a partir da main (ex.: num git worktree) e, desta branch,
npm run medir -- --api=antiga
```

Cada leitura é chamada 1 vez para aquecer e depois 10 vezes (`MEDIR_VEZES`). p50/p95 em ms, medidos no `vercel dev` local
contra o Supabase de produção: servem para comparar fases entre si, não como latência de produção.

## Fase 1 (02/12/2026): antes x depois

Conta Pai (sem conta Filha nas variáveis). `vercel dev` local no Windows, Supabase de produção.
As duas APIs rodaram ao mesmo tempo (antiga a partir da `main` num worktree, na :3010; nova na :3005),
medidas em rodadas intercaladas. p50/p95 em ms.

| Leitura | Antiga, rodada 1 | Nova, rodada 1 | Antiga, rodada 2 | Nova, rodada 2 |
|---|---|---|---|---|
| tarefas (lista) | 1372 / 1697 | 1497 / 1590 | 1615 / 1699 | 1779 / 2501 |
| tarefa (detalhe) | 1602 / 2323 | 1537 / 2237 | 1304 / 1446 | 1653 / 2001 |
| localidades | 1521 / 2107 | 1482 / 2032 | 1491 / 2641 | 1560 / 1669 |
| interfaces | 1478 / 2103 | 1465 / 1559 | 1340 / 1423 | 1478 / 1649 |
| objetos | 1504 / 1942 | 1503 / 1862 | 1304 / 1579 | 1536 / 3363 |
| info da empresa | 1595 / 1941 | 1833 / 2242 | 1858 / 4559 | 1812 / 3708 |

**Conclusão: no `vercel dev` local não dá para ver diferença entre as duas.** O tempo é quase todo do
próprio `vercel dev`, que no Windows sobe um processo por requisição:

| Referência | p50 |
|---|---|
| Supabase direto (PostgREST, `localidades` limit 1) | 221 ms (p95 319) |
| Função nova que responde 400 sem tocar no banco | ~1,8 s |

As diferenças da tabela (±300 ms) estão dentro desse ruído. Para medir de verdade, rode o script contra um
deploy (preview ou produção: `MEDIR_URL=https://… npm run medir`), antes e depois.

O que deve melhorar em produção, pelo código (não medido aqui): cliente do Supabase e transporter do e-mail
reaproveitados entre invocações quentes, `bcrypt` comparando contra hash falso só no login inválido, e o
import sem a espera de 150 ms entre lotes de interfaces. O ganho grande de leitura é da fase 2 (índices; ver
`docs/schema-atual.md`).

## Fase 2 (02/12/2026): handlers chamados direto (sem `vercel dev`)

Para tirar o ruído do `vercel dev`, as duas fases foram medidas importando os handlers no próprio Node
(`npm run medir -- --direto` para a fase atual; a fase 1 rodou a partir de uma cópia do código, sem commit) contra
o Supabase de produção, conta Pai, 15 chamadas intercaladas por leitura. p50 / p95 em ms.

| Leitura | Fase 1 | Fase 2 |
|---|---|---|
| tarefas (lista) | 195 / 227 | 229 / 635 |
| tarefa (detalhe) | 202 / 603 | 231 / 549 |
| localidades | 219 / 244 | 199 / 237 |
| interfaces | 226 / 233 | 202 / 539 |
| objetos | 219 / 668 | 221 / 526 |
| info da empresa (`me`) | 418 / 877 | 418 / 446 |

- As leituras são uma ida ao banco cada (~200 ms daqui até o Supabase); com 6 tarefas e 92 interfaces os índices
  da migration 001 ainda não aparecem. A lista da fase 2 faz a página e a contagem por status em paralelo
  (`contar_tarefas`), por isso uns 30 ms a mais na primeira página; as páginas seguintes não contam.
- O p95 alto em algumas linhas são picos isolados de rede (aparecem nas duas fases, em leituras diferentes a cada rodada).

**Import** (localidade de teste, apagada no fim; 300 interfaces com alias + 700 address + 50 addrgrp, 6 rodadas
intercaladas):

| | Fase 1 (deletes + lotes de 50) | Fase 2 (`importar_config`, uma transação) |
|---|---|---|
| p50 | 2471 ms | 348 ms |
| mínimo | 2233 ms | 298 ms |

**createRegra / createObjeto:** não medidos ao vivo (não há conta Filha no `.env.local`, e a chamada grava no banco de
produção e manda e-mail de verdade). Pelo código: antes a resposta esperava o envio pelo Gmail (SMTP, tipicamente
1 a 3 s); agora responde logo depois do insert e o e-mail sai com `waitUntil`. O teste `server/segundo-plano.test.js`
confere que a resposta volta antes de o envio terminar. Para medir: com uma conta Filha, abra uma regra pelo app e
compare o tempo da chamada `tasks` na aba Rede do navegador (antes ~ insert + SMTP; depois ~ insert).

## Fase 3 (02/12/2026): TanStack Query no front

### Requisições por tela

Medido com Chromium (Playwright) no **build de produção** (`vite build` + `vite preview` encaminhando `/api` para o
`vercel dev`), conta Pai, contando as chamadas `/api` de cada passo. No `npm run dev` os números de montagem dobram
(o `React.StrictMode` monta duas vezes e a primeira requisição é cancelada); em produção isso não acontece.
"Antes" é o front da fase 2 (fetch manual em cada tela), contado pelo código: cada montagem buscava tudo de novo.

| Passo | Antes (fase 2) | Depois (fase 3) |
|---|---|---|
| login → tarefas | 2 (`login`, `tasks.list`) | 3 (`login`, `account.me`, `tasks.list`) + o prefetch do detalhe se o mouse estiver sobre uma linha |
| abrir o detalhe de uma tarefa | 1 (`tasks.get` a cada abertura) | 0 no clique: o `tasks.get` sai no hover/foco da linha (prefetch); reabrir em 30 s: 0 |
| tarefas → Configurações (Informações) | 1 (`account.me`) | 0 (o `me` já está em cache, buscado pelo AppShell) |
| Configurações → tarefas (< 30 s) | 1 (`tasks.list`) | 0 |
| **Total do percurso** | **5** | **4** (e nenhuma espera na navegação) |
| filtrar por status / buscar | 0 (filtro local nas 10 últimas) | 1 por filtro novo (servidor, debounce de 300 ms na busca); voltar a um filtro já visto em 30 s: 0 |
| "Carregar mais" | não existia | 1 por página (`cursor`) |
| formulário: localidade A → B → A | 6 (interfaces + objetos a cada troca) | 4 (A e B uma vez; voltar para A sai do cache por 5 min) |
| aba Interfaces depois de renomear uma localidade | 2 (`localidades`, `interfaces`) | 1 (`localidades`, refeita pela invalidação; o nome novo já estava no cache) |

O `account.me` novo no login é a validação da sessão em segundo plano (pedida pela fase 3) e é reaproveitado pela aba Informações.

### p50 das ações principais (handlers no Node, sem `vercel dev`, Supabase de produção, conta Pai)

`npm run medir -- --direto` (15 chamadas por leitura, depois de 1 de aquecimento) e o login medido do mesmo jeito (10 chamadas).
p50 / p95 em ms.

| Ação | p50 / p95 | Percebido na tela (fase 3) |
|---|---|---|
| login | 303 / 718 | igual (uma ida) |
| tarefas (lista + contagens) | 221 / 420 | 0 ao voltar à tela em até 30 s |
| tarefa (detalhe) | 211 / 232 | 0 com o prefetch do hover |
| localidades | 207 / 224 | 0 em cache (5 min) |
| interfaces | 197 / 227 | 0 em cache ou com o prefetch do seletor |
| objetos | 207 / 233 | 0 em cache ou com o prefetch do seletor |
| info da empresa (`me`) | 405 / 490 | 0 na aba Informações (já em cache) |
| mudar status | (escrita; não medida contra produção) | 0: otimista, a linha muda antes da resposta |
| import (1050 itens) | 348 (fase 2) | igual |

### Conferido no navegador (15 verificações, todas ok)

Detalhe aberto do cache do prefetch; Informações sem nova requisição; voltar a Tarefas em < 30 s sem refazer a lista;
filtro de status e busca no servidor (nenhuma requisição antes de 300 ms, uma depois); "Nenhuma tarefa com esses filtros";
"Carregar mais" com `limite: 2` forçado na requisição (6 tarefas em 3 páginas, sem repetir, com `cursor`); status otimista com
a requisição abortada (Concluído → Cancelado na hora → Concluído de volta, com toast); renomear uma localidade e o seletor da
aba Interfaces já mostrar o nome novo; logout limpando o storage e o login seguinte buscando a lista do servidor (skeleton,
sem dado em cache); token inválido no storage caindo no login com "Sua sessão expirou". Reset com token inválido e
"Esqueci minha senha" também conferidos. A localidade de teste foi criada, renomeada e apagada.
