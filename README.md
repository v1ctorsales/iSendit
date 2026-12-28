# iSendIt

Sistema de chamados de segurança da informação que gera, a partir de cada pedido, o script de CLI do FortiGate (FortiOS) pronto para colar no firewall.

Site: [isendit.com.br](https://isendit.com.br)

![Tela de login](docs/images/login.png)

## Entendendo o sistema

Há dois tipos de empresa no iSendIt:

- **Administradora**: o time que administra o firewall. Cadastra os clientes, importa a configuração do FortiGate, recebe os chamados e aplica os scripts.
- **Cliente**: a empresa ou área que precisa da mudança. Abre os chamados e acompanha o andamento.

Cada empresa pode ter vários usuários, com perfil **Admin** ou **Analista**.

O iSendIt não se conecta ao FortiGate: quem aplica o script é sempre o time da Administradora.

### 1. A Administradora importa a configuração

O sistema lê a saída dos comandos `show` do FortiGate e monta o inventário de cada localidade: interfaces, zonas, SD-WAN, endereços, serviços, usuários, perfis de segurança, VIPs, IP pools e nomes de VPN. O arquivo não é guardado, e senhas e chaves não são armazenadas.

### 2. O cliente abre o chamado

O formulário só aceita o que existe no inventário da localidade. Se faltar um objeto, dá para pedi-lo sem sair da tela.

![Formulário de regra de firewall](docs/images/nova-regra.png)

Tipos de chamado:

| Tipo | O que cobre |
|---|---|
| Regra de firewall | Origem, destino, serviços, usuários, perfis de segurança, NAT, log e status |
| Endereços | IP/sub-rede, FQDN, MAC e grupo de endereços |
| Serviços | TCP, UDP, SCTP, ICMP, IP e grupo de serviços |
| NAT | VIP e IP pool |
| VPN IPsec site-to-site | Fases 1 e 2, rotas e, se pedido, as regras de firewall |

### 3. A Administradora recebe o chamado

O chamado aparece na lista e gera um aviso por e-mail. Cada um tem número, responsável, status e uma conversa entre as duas empresas.

![Lista de chamados da Administradora](docs/images/chamados.png)

### 4. O script já está pronto

Basta copiar e colar no terminal do firewall. Todo script leva o número do chamado no comentário (`ISendIt#48`), para rastrear a mudança depois.

![Chamado aberto com o script FortiOS](docs/images/script.png)

Se a regra depende de um objeto que ainda não foi criado, o script fica bloqueado até o chamado desse objeto ser concluído.

> As telas acima usam dados fictícios.

## Segurança

- Campos sensíveis cifrados no banco com AES-256-GCM.
- Verificação em duas etapas (TOTP) opcional, com códigos de recuperação.
- Limite de tentativas de login e histórico de atividade da conta.
- Isolamento entre empresas aplicado no servidor, a partir do token de sessão.
- A chave pré-compartilhada da VPN nunca é enviada ao servidor: ela só entra no script na hora de copiar, no navegador.

## Stack

| Camada | Tecnologias |
|---|---|
| Frontend | React 18, JavaScript, Vite, React Router 6, TanStack Query 5 |
| Interface | Tailwind CSS 4, shadcn/ui (Radix), Lucide, Sonner |
| Backend | Node.js (20 ou superior), Vercel Serverless Functions, Zod, JWT, bcrypt |
| Banco | Supabase (PostgreSQL), com migrations e funções SQL |
| E-mail | Resend |
| Qualidade | Vitest, ESLint, Prettier |
| Deploy | Vercel |

A interface está disponível em português e inglês.

## Estrutura

```
api/        endpoints (Vercel Functions), um por recurso
server/     regras de negócio, autenticação, criptografia e geração dos scripts FortiOS
src/        frontend em React, organizado por funcionalidade
supabase/   migrations e SQL do banco
scripts/    ferramentas de linha de comando
docs/       documentação técnica
```

## Rodando localmente

Você precisa do Node.js 20 ou superior, de um banco no Supabase e de um projeto na Vercel. As migrations de `supabase/migrations` evoluem um banco que já existe: elas não criam as tabelas iniciais (`empresas`, `tasks`, `localidades`, `interfaces` e `objetos`), descritas em [`docs/schema-atual.md`](docs/schema-atual.md).

```bash
npm install
npx vercel dev
```

As variáveis de ambiente estão descritas em [`.env.example`](.env.example). O `vercel dev` lê as do ambiente Development do projeto na Vercel. O `npm run dev` sozinho sobe só o frontend, sem a API.

| Comando | O que faz |
|---|---|
| `npm test` | Roda os testes |
| `npm run lint` | Verifica o código com o ESLint |
| `npm run build` | Gera o build de produção |

## Documentação

- [Fluxos do sistema](docs/fluxos.md)
- [API](docs/api.md)
- [Frontend](docs/frontend.md)
- [Banco de dados](docs/schema-atual.md)
- [Criptografia](docs/cripto.md)

## Direito de uso

Este sistema foi idealizado, desenvolvido e é distribuído por **Gabriel Gatti** e **Victor Sales**.

O iSendIt não é afiliado à Fortinet, Inc. FortiGate e FortiOS são marcas da Fortinet, Inc.
