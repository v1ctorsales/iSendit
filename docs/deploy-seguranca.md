# Deploy da segurança (migration 022)

As duas fases (1: seção Segurança; 2: verificação em duas etapas) usam a mesma migration e vão juntas num deploy só. Ordem:

1. **`022_seguranca.sql`**: a qualquer momento antes do deploy, e **antes de qualquer teste** com o código novo (também no
   `vercel dev`: o banco é o de produção). Só aditiva: o código no ar não cita nada dela. Já aplicada (27/12/2026).
2. Deploy do código.

⚠ Código novo **sem** a 022 = todo login responde 500 (`registrar_tentativas` não existe).

## 022

1. No SQL Editor, rode a prévia (comentada) de `supabase/migrations/022_seguranca.sql`: 1 linha, `usuarios = true`, `mfa = 0`.
2. Rode a migration inteira (`begin` … `commit`).
3. Rode a conferência do fim do arquivo: 3 tabelas com RLS ligado e sem policies; 6 funções com `security_definer = false`,
   `anon_executa = false`, `service_role_executa = true`; `com_mfa = 0`.

Nenhuma variável de ambiente nova.

## Depois do deploy, conferir

- Entrar com uma senha **antiga** (fora da regra nova) continua funcionando.
- Configurações > Segurança aparece para Admin e Analista, na Administradora e no cliente.
- Trocar a senha: menos de 8 caracteres ou sem especial não passa; com a senha nova, chega o e-mail "Sua senha do iSendIt foi
  alterada" e "Senha alterada" entra na Atividade recente.
- Dois navegadores com o mesmo login: "Sair dos outros dispositivos" num deles derruba só o outro (na próxima chamada).
- Errar a senha 11 vezes: a 11ª responde "Muitas tentativas…" (15 min, só para esse e-mail nesse IP).
- No SQL Editor, `select chave, total, expira_em from tentativas_acesso limit 20;`: nenhuma chave com e-mail ou IP legível.

Verificação em duas etapas (com um usuário de teste):

- Bolinha âmbar em Configurações e na aba Segurança; some ao concluir a ativação e volta ao desativar.
- Ativar lendo o QR no celular; sair e entrar: a senha sozinha não entra, o código do app sim, e o mesmo código não vale de novo.
- Entrar com um código de recuperação: chega o e-mail com quantos restam.
- "Esqueci minha senha": depois de redefinir, o código continua sendo pedido.
- Um Admin desliga a de outra pessoa em Usuários; ela recebe o e-mail com o nome dele.
- No SQL Editor: `select count(*) from usuarios where mfa_segredo is not null and mfa_segredo not like 'enc:v%';` = 0.

⚠ Quem ativar no `vercel dev` antes do deploy fica com a verificação ligada de verdade (o banco é o de produção), mas o site no
ar só passa a pedir o código depois do deploy.

## Alguém perdeu o celular e os códigos

- Usuário comum: um Admin da conta (Usuários > menu da pessoa). Proprietário de um cliente: um Admin da Administradora (Clientes >
  painel > Acesso).
- Proprietário de uma Administradora: confirme por outro canal que é a pessoa e rode `npm run cripto -- desativar-mfa --email
  x@y.com` (prévia) e depois com `--aplicar`.

## Destravar alguém antes da hora

O bloqueio acaba sozinho (15 min; 1 h no limite por e-mail; 24 h depois de 20 códigos de duas etapas errados). As chaves são HMAC, então não dá para achar a de uma pessoa pelo
e-mail; para liberar todo mundo: `delete from public.tentativas_acesso;`. Só zera os contadores.

## Reverter

1. Volte o deploy anterior. Só isso basta: a migration pode ficar. ⚠ O código anterior não pede o código de duas etapas: quem
   ativou volta a entrar só com a senha até o próximo deploy.
2. Para tirar também o banco, **com o código novo fora do ar**, rode o bloco comentado no fim da `022_seguranca.sql`. Quem tinha
   ativado a verificação em duas etapas perde a ativação; a atividade recente é apagada.

Senhas criadas com a regra nova continuam valendo no código antigo.
