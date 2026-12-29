# Pedir com IA: como acrescentar um tipo de pedido

O motor (`server/ia/motor.js`), a página e a conversa (`src/features/ia`) não citam tipo nenhum: percorrem dois registros com os mesmos
ids. Um tipo novo não muda nenhum dos três nem precisa de migration (o tipo ativo e as interpretações vão em `ia_conversas.conteudo`).

**Antes:** o pedido já precisa existir sem a IA: ação na API que aceite `conversaIa` (o selo), regras em `server/validar-pedido.js` e
formulário dividido em estado puro, hook e tela, como `src/features/vpn/{vpn-estado.js,use-vpn-form.js,vpn-form.jsx}`.

## Passos

1. **Servidor:** `server/ia/tipos/<id>.js`, com o contrato descrito no topo de `server/ia/tipos/index.js`, e o tipo na lista
   `REGISTRO`. `resolver` só devolve o que o envio aceitaria; o que o iSendIt não oferece é `nao_suportado`, nunca o mais próximo.
2. **Estado do formulário:** um `criarPreenchedor` (`src/lib/preencher-ia.js`) e as ações `localidade`, `aplicarIa`, `fimDoRealce`,
   `sugerirNome` e `reset` no reducer. `formularioPreenchido` recebe o `form` que o hook devolve: um valor padrão que o hook calcula
   (o serviço `ALL` da VPN) não pode contar como preenchido, senão a tela pede confirmação para sair sem nada feito.
3. **Front:** `src/features/ia/tipos/<id>.jsx`, com o contrato descrito no topo de `src/features/ia/tipos/index.js`, e o tipo no
   `REGISTRO` de lá.
4. **Textos:** `ia.tipos.<id>` nos dois dicionários (`src/i18n/dicionarios/{pt-BR,en}/app.js`) e, se couber, um exemplo em
   `ia.inicio.exemplos`. Motivos novos de `valor_invalido`: `ia.invalido`.
5. **Avaliação:** casos em `scripts/avaliar-ia-casos.mjs`, inclusive frases que parecem outro tipo. Nenhuma pode aparecer no prompt.
   `npm run ia:avaliar -- deteccao` e `-- <id>` gastam a cota do provedor; nenhuma linha `GRAVE`.
6. **Documentação:** situações e campos em `docs/api.md`, o roteiro de `docs/deploy-ia.md` e a Ajuda (`ajuda.ia`).

## Testes que conferem o contrato

| Teste | O que pega |
|---|---|
| `server/ia/tipos/tipos.test.js` | peças que faltam no tipo do servidor |
| `src/features/ia/tipos/tipos.test.js` | ids diferentes do servidor, peças e textos que faltam nos dois idiomas, campo sem controle na tela, página ou conversa citando um tipo |
| `scripts/avaliar-ia-casos.test.mjs` | casos de avaliação malformados |
| `src/features/ia/conversa-estado.test.js` | mensagens, próximo passo, `naoUsados` e segredos |

Acrescente também os testes do `aplicarIa` do estado novo. Nunca registre no log o texto da pessoa, a resposta da IA nem nomes do
inventário; chave ou senha nunca vira campo.
