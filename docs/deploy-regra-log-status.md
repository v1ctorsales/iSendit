# Deploy: log e status da regra (migration 019)

Ajuste do formulário de regra: "Registrar todo o tráfego" (`set logtraffic all | utm`) e "Regra habilitada"
(`set status enable | disable`), sempre explícitos no script.

## Ordem

1. **Depois da 018** (a 019 recria a `criar_chamado` da 018 com as duas colunas no insert).
2. Rode a PRÉVIA de `supabase/migrations/019_regra_log_status.sql` (descomente): `criar_chamado` existe e as colunas não.
3. Rode a 019 inteira no SQL Editor (uma transação) e a CONFERÊNCIA do fim do arquivo.
4. Deploy do código.

A 019 é compatível com o código no ar: ele não manda `log_trafego` nem `habilitada`, e as colunas ficam null (chamados
antigos e de objeto continuam null: o detalhe não mostra os campos e a lista não mostra o selo).

## Teste em produção

1. Cliente abre uma regra com os dois controles no padrão: o script tem `set logtraffic utm` e `set status enable` depois
   de `set nat`; o detalhe mostra "Log: Eventos de segurança" e "Status da regra: Habilitada"; a lista, sem selo.
2. Outra regra com "Registrar todo o tráfego" ligado e "Regra habilitada" desligado: `set logtraffic all` e
   `set status disable`; a lista mostra o selo "Criada desabilitada" (tabela e cards); o e-mail traz os dois campos.
3. Um chamado antigo abre sem os dois campos e sem selo.
