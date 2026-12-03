# Marca iSendIt

Guia curto para quem mexe no site público, no app ou em material de venda.

## Propósito

O iSendIt organiza pedidos de mudança em firewall FortiGate entre quem pede (empresa filha) e quem administra (empresa Pai). A promessa é simples e verificável: **o pedido já chega com o script FortiOS pronto**. Tudo o que a marca diz precisa caber nessa promessa.

## Tom de voz

Técnico, direto e honesto. Falamos com profissionais de rede e segurança: eles percebem exagero na hora.

| Faça | Não faça |
|---|---|
| "O script FortiOS é gerado no mesmo formato." | "Automação inteligente com IA para sua segurança." |
| "Interfaces e objetos escolhidos do config importado." | "Integração total com o seu firewall." (não nos conectamos ao FortiGate) |
| "Aprovação antes de aplicar: **Em breve**." | Listar recurso futuro como se já existisse. |
| "Teste o Pro por 14 dias, sem cartão." | "Mais de 500 empresas confiam no iSendIt." (sem números inventados) |
| "Fale com a gente." | "Suporte 24/7 com SLA de 15 minutos." (sem SLA, uptime ou certificação) |
| Frases curtas, voz ativa, pt-BR, "você". | Jargão de marketing, CAIXA ALTA, exclamação em série. |

Regras fixas:
- Nada de SLA, tempo de resposta, uptime, certificações, depoimentos, logos de clientes ou números que não podemos provar.
- Recurso que não existe leva o selo **Em breve** (componente `EmBreveBadge`).
- FortiGate, FortiOS e Fortinet só para descrever compatibilidade. Nunca o logo da Fortinet. O rodapé sempre traz "iSendIt não é afiliado à Fortinet, Inc." (`comum.site.avisoFortinet` nos dicionários; em inglês, "iSendIt is not affiliated with Fortinet, Inc.").
- Nomes: **iSendIt** (I maiúsculo no fim), empresa **Pai**, empresa **filha**.

## Tom de voz em inglês

O site público também sai em inglês, para MSPs e times de rede fora do Brasil (textos em `src/i18n/dicionarios/en/`).
Não é tradução palavra por palavra: escreva como um engenheiro de rede escreveria. As regras fixas valem igual
(nada de SLA, números inventados ou depoimentos; "Coming soon" nunca vira disponível; o aviso da Fortinet no rodapé).

| Faça | Não faça |
|---|---|
| "Firewall change requests that arrive with the script ready." | "Revolutionize your security operations with AI." |
| "The team that manages the firewall" / "the client or branch that requests the change". "Parent company" e "child company" só onde o papel precisa de nome (Como funciona). | "Parent company" e "child company" no texto de marketing; "mother company", "daughter company". |
| "FortiOS CLI script", "managed firewall", "location" (localidade). | "Site" para localidade (confunde com o site), "seamless integration". |
| "Try Pro free for 14 days, no credit card." | "Start your FREE trial NOW!!!" |
| Frases curtas, voz ativa, "you", inglês americano (color, canceled). | Exclamações, CAIXA ALTA, contrações forçadas ou gírias. |

Exemplos (pt-BR → en):
1. "Pedidos de regra de firewall que já chegam com o script pronto" → "Firewall change requests that arrive with the script ready".
2. "Só a empresa Pai paga. Empresas filhas são ilimitadas em todos os planos." → "Only the team that manages the firewall pays. Clients and branches are unlimited on every plan."
3. "O iSendIt não se conecta ao FortiGate: quem aplica é sempre o seu time." → "iSendIt never connects to the FortiGate: your team always applies the change."

## Logo

- `src/assets/brand/logo.svg`: símbolo + "iSendIt" em Inter Bold convertida em curvas. "iSend" usa `currentColor` (se adapta ao tema) e "It" usa o roxo `#AD49E1`.
- `src/assets/brand/logo-mark.svg`: só o símbolo (quadrado arredondado com gradiente `#B95AE8 → #7D33A3` e o avião de papel branco). Usado no favicon, nos ícones e no menu recolhido.
- No código, use `<Logo />` de `src/components/brand/logo.jsx` (`variant="mark"` para o símbolo). Para voltar ao logo antigo, troque uma linha nesse arquivo: `export const Logo = LogoAntigo;`.
- Área de respiro: no mínimo metade da altura do símbolo em volta. Tamanho mínimo: 16 px de altura para o símbolo, 24 px para o logo completo.
- Não distorça, não troque as cores do símbolo, não aplique sombra nem contorno.

Ícones gerados a partir do símbolo (`public/favicon/`): `favicon.svg`, `favicon.ico` (16/32/48), `icon-16/32/192/512.png`, `icon-maskable-512.png` (zona segura de 80%) e `apple-touch-icon.png` (180, fundo cheio). A imagem de compartilhamento é `public/og-image.png` (1200×630).

## Paleta

Tokens em `src/styles/globals.css` (claro / escuro). Use sempre o token, não o hex.

| Token | Claro | Escuro | Uso |
|---|---|---|---|
| `--primary` | `#AD49E1` | `#B965E6` | Destaques do app, ícones, foco |
| `--brand-solid` | `#7D33A3` | `#9A3FCF` | Fundo de botão principal do site (texto branco, contraste AA) |
| `--brand-text` | `#7D33A3` | `#C98AF0` | Texto/ícone roxo sobre o fundo (contraste AA) |
| `--secondary` | `#F5E1FF` | `#2E2338` | Fundos suaves, chips |
| `--background` | `#FFFFFF` | `#141118` | Fundo |
| `--foreground` | `#1C1622` | `#F2EEF6` | Texto |
| `--muted-foreground` | `#6B6475` | `#A69FB0` | Texto secundário |
| `--border` | `#E4DFE9` | | Bordas |
| `--destructive` | `#C62828` | | Erros, exclusão |
| Status | `#3FABFF` aberto, `#FFDB0F` em andamento, `#29DC77` concluído, `#BF4141` cancelado | | Só para status de tarefa |

Bloco de código (scripts): tema Dracula, fundo `#282A36`, texto `#F8F8F2`, palavras-chave `#FF79C6`, valores `#F1FA8C`.

Branco sobre `#AD49E1` fica em 4,4:1 (abaixo de AA para texto pequeno): por isso o site usa `brand-solid` nos botões.

## Tipografia

- **Inter** (variável, `@fontsource-variable/inter`) para todo o texto. Títulos em 600, `tracking-tight`, `text-balance`. Corpo em 400, 15 a 18 px.
- **JetBrains Mono** (variável, `@fontsource-variable/jetbrains-mono`, classe `font-code`) para scripts, nomes de objetos e interfaces. Carregada só no site público.
- Escala do site: h1 36/48 px, h2 24/30 px, h3 16 a 18 px, eyebrow 14 px em maiúsculas com a cor `brand-text`.

## Ícones

[lucide-react](https://lucide.dev), traço entre 1,5 e 2 (o padrão da lib é 2). Tamanhos: 16 px em linha de texto, 20 px em cartões, 24 a 28 px em destaques. Ícone decorativo sempre com `aria-hidden="true"`.

## Forma e espaço

- Raio: `--radius` = 10 px. Cartões `rounded-xl` (14 px), blocos de destaque `rounded-2xl`, chips `rounded-full`.
- Sombras: discretas (`shadow-sm` em cartões, `shadow-md`/`shadow-lg` só no mockup do hero e no bloco de código).
- Espaçamento: grade de 4 px. Seções com `py-16`/`py-20`, contêiner até 1152 px (`max-w-6xl`) com `px-4 sm:px-6 lg:px-8`. Alvos de toque com 40 a 44 px.

## Como mostrar o produto

- Use **componentes reais** (como o `PedidoMockup` do hero), não prints borrados nem telas inventadas.
- Scripts de exemplo seguem **exatamente** o formato gerado hoje (`docs/api.md` → `createRegra` / `createObjeto`): `edit 0`, portas em maiúsculas, `set nat` só com `accept`. Os exemplos ficam em `src/features/site/exemplos.js`.
- Dados de exemplo fictícios e neutros (`FILIAL-RJ-PARA-ERP`, `SRV_ERP`, `LAN`, `WAN`). Nunca nomes de clientes reais.
- Animações só de entrada (fade/slide curto) e desligadas com `prefers-reduced-motion`.
