# Deploy: NAT (migration 023)

IP pool na regra (SNAT), VIP no destino (DNAT), pedido de VIP e de IP pool e aviso de Central NAT. **Nenhuma variável de ambiente
nova.** Especificação: `docs/especificacoes/entrega-t1-nat.txt`. O que mudou: `docs/api.md` ("NAT na regra…"), fluxo 33 em
`docs/fluxos.md`, `docs/frontend.md`, `docs/cripto.md`, `docs/schema-atual.md`.

Pré-requisito: 010 a 022 já no banco.

## Ordem

1. **023 no SQL Editor**: primeiro a prévia do topo do arquivo (só leitura; guarde o resultado da consulta 4), depois a migration
   inteira (`begin` … `commit`) e a conferência do fim. O código no ar continua funcionando com ela.
2. **Teste** no `vercel dev` (roteiro abaixo).
3. **Deploy.** Sem a 023, importar, abrir o formulário de regra e criar chamados dão 500.
4. **Reimportar as localidades com os comandos novos**, depois do deploy. Até lá, as regras continuam saindo (sem NAT ou com o IP da
   interface); só IP pool e VIP ficam indisponíveis. Texto sugerido para as Administradoras:
   > Agora dá para pedir regras com IP pool e com VIP, e também pedir a criação dos dois. Para liberar, reimporte cada localidade em
   > Configurações > Clientes > localidade > Importar config, com os comandos novos (Como exportar do FortiGate).

   Comandos a mais: `show firewall vip`, `show firewall vipgrp` e `show firewall ippool`. Importar de novo com um arquivo **antigo**
   apaga os VIPs e pools da localidade e ela volta a "não se sabe".

## Conferência depois do deploy

```sql
select central_nat, count(*) from public.localidades group by 1;
select categoria, espaco, count(*) from public.objetos where categoria in ('vip', 'grupo_vip', 'ippool') group by 1, 2;
select count(*) from public.tasks where nat_info is not null and nat_info not like 'enc:v%';  -- esperado: 0
```

E `npm run cripto -- verificar`, que passa a ler `tasks.nat_info` (só funciona com a 023 aplicada).

## Roteiro de teste

Com uma localidade de teste (`LAB-NAT`) de um cliente de teste; apague no fim.

1. **Importar** `server/fortios/__fixtures__/config-nat.txt`: VIPs 6, Grupos de VIP 2, IP pools 4 e Central NAT desligado.
2. **Uma regra com cada opção de NAT**: sem NAT; IP da interface; IP pool `POOL_OVERLOAD`, com
   `set nat "enable"`, `set ippool enable` e `set poolname "POOL_OVERLOAD"` no script. O NAT aparece no detalhe e no e-mail.
3. **VIP:** origem `wan1` e destino `VIP_TCP`: passa. Troque a origem para `port5`: erro no Destino e envio bloqueado. Origem
   `ZONA_WAN` com `VIP_UDP_FAIXA` (`wan2` é membro): passa. `VIP_ZTNA` não aparece na lista.
4. **Pedir pelo painel:** numa regra, "Novo objeto" no Destino (VIP) e no IP pool. Os dois entram com o selo Pendente e a regra sai
   bloqueada. Conclua os dois: a regra libera o script.
5. **Cancelar** um VIP com regra dependente: o aviso cita a regra, e ela é cancelada junto.
6. **Central NAT:** importe o mesmo arquivo com `    set central-nat enable` dentro de `config system settings`. O formulário de
   regra mostra o aviso; a regra sem NAT sai sem nenhuma linha de NAT; VIP e IP pool não podem ser pedidos.
7. **Localidade não reimportada:** sem NAT e com IP da interface funcionam; IP pool desabilitado com o pedido de reimportação.

## Laboratório (FortiGate 7.4)

Cole no console os scripts de VIP, de IP pool e das regras e confira:
- VIP e endereço comum juntos no `set dstaddr`;
- VIP de `wan1` com a origem numa zona que contém a `wan1`;
- VIP de `wan1` com a origem `any`.

Se o FortiOS recusar algum desses casos, a regra a ajustar é `interfaceDoVipServe` (`server/fortios/nat.js` e `src/lib/nat.js`).

## Reverter

Volte o deploy anterior; a 023 pode ficar. Os chamados de VIP e IP pool já abertos aparecem no código antigo sem rótulo próprio.
Para tirar também o banco, com o código novo fora do ar, siga o bloco REVERSÃO no fim da `023_nat.sql`: ele começa pela consulta
que diz se já há chamados de NAT (se houver, fique com a 023).
