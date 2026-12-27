# Deploy: T2, VPN IPsec site-to-site (migration 024)

Importação dos túneis e nomes de VPN, pedido de VPN (`/vpn`), chave pré-compartilhada só no navegador e parâmetros para o peer.
**Nenhuma variável de ambiente nova.** Especificação: `docs/especificacoes/entrega-t2.txt`. O que mudou: `docs/api.md` ("VPN na
importação" e "Pedido de VPN IPsec"), fluxos 34 a 36 em `docs/fluxos.md`, `docs/frontend.md`, `docs/cripto.md`,
`docs/schema-atual.md`.

A branch `feat/t2` contém também o NAT, que ainda não está na `main`: **este deploy leva os dois**, com as migrations 023 e 024.
Pré-requisito: 010 a 022 já no banco.

## Ordem

1. **023 no SQL Editor** (`supabase/migrations/023_nat.sql`): a prévia do topo (só leitura; guarde o resultado), a migration
   inteira (`begin` … `commit`) e a conferência do fim.
2. **024 no SQL Editor** (`supabase/migrations/024_vpn.sql`), do mesmo jeito. A prévia 1 dela confirma que a 023 entrou. O código no
   ar continua funcionando com as duas.
3. **Teste** no `vercel dev`: o roteiro abaixo e o do NAT (`docs/deploy-nat.md`).
4. **Deploy.** Sem a 024, listar interfaces, importar, abrir o formulário de regra e criar chamados dão 500, e
   `npm run cripto -- verificar` também falha.
5. **Reimportar as localidades** com os comandos novos (Configurações > Clientes > localidade > Importar config). Sem isso a VPN
   funciona, mas sem conferir os nomes de phase2 e sem mostrar o IP das WANs, e os túneis antigos aparecem como interface comum.
   Texto sugerido para as Administradoras:
   > Agora dá para pedir VPN IPsec site-to-site. Para conferirmos os nomes já usados e mostrarmos o IP das WANs, reimporte cada
   > localidade em Configurações > Clientes > localidade > Importar config, com os comandos novos. A chave das VPNs não é importada.

## Roteiro de teste (as 4 fases)

> **O banco do `vercel dev` é o de produção.** Use só uma localidade de teste (`LAB-VPN`) de um cliente de teste, com e-mails seus, e
> siga a limpeza no fim. Use chaves inventadas, nunca a de uma VPN real.

Preparação: a Administradora numa janela e o Admin do cliente em outra (anônima); um Analista do cliente para o passo 26. Ao abrir
cada chamado, defina um responsável: sem ele o status não muda.

### Fase 1: importação

1. **Antes de importar**, no painel da `LAB-VPN`: "VPNs: reimporte com os comandos novos".
2. **Importe** `server/fortios/__fixtures__/config-t2.txt`: Zonas 1, Zonas SD-WAN 2, Interfaces 1, Túneis de VPN 2, Nomes de VPN 3.
   O painel passa a "VPNs: importadas".
3. **A chave do arquivo não sai do navegador:** na aba Rede, o corpo do `import` não tem `psksecret` nem `ENC`.
4. **Seção Interfaces:** `VPN-FILIAL` (alias Filial SP) e `ssl.root` com o selo VPN; `ZONA_LAN` com Zona; `virtual-wan-link` e
   `SDWAN-VPN` com SD-WAN. `wan1`, `wan2` e `VPN-SDWAN` não aparecem (são membros).
5. **Cliente, Enviar regra:** o selo VPN aparece no seletor de interface. **Enviar objeto > VIP:** `VPN-FILIAL`, `ssl.root` e
   `VPN-SDWAN` aparecem na interface externa, com o selo.

### Fases 2 e 3: o pedido

6. **Preparar as redes** (cliente, Enviar objeto): IP/Subnet `REDE_SP` = `172.20.0.0/16` e `REDE_RJ` = `172.30.1.0/24`. A
   Administradora conclui os dois chamados.
7. **Tela** (`/vpn`, localidade `LAB-VPN`): a WAN oferece `wan1` (com zona, alias e o IP `203.0.113.2`) e `wan2` (sem IP, é DHCP),
   nunca `VPN-SDWAN`. O objeto `all` não aparece nas redes. Não há campo de chave, só o aviso.
8. **Nome:** `vpn-filial` (outra caixa) e `port3` são recusados na hora; `VPN COM ESPACO` também; o campo para em 15 caracteres.
9. **Redes:** `REDE_LAN` nos dois lados dá erro de sobreposição nos dois campos. Peer `192.168.0.1`: aviso que não bloqueia.
10. **Criptografia:** com IKE 1, a opção AES256-GCM some. Com PFS desligado, some o DH da phase2. "Voltar ao padrão" desfaz.
11. **VPN só com objetos existentes:** nome `LAB1`, WAN `wan1`, local `REDE_LAN` na `ZONA_LAN`, peer `198.51.100.7`, remotas `REDE_SP`
    e `REDE_RJ`, serviço `HTTPS`, comentário "Teste". Envie: aviso com o número do chamado.
12. **E-mail** da Administradora: script com `set psksecret <PSK PENDENTE: copie o script pelo iSendIt>` e o aviso de que a chave não está
    nele.
13. **Nome repetido:** outra VPN `lab1` é recusada ("já existe um chamado em aberto…").
14. **Rede nova pelo painel:** VPN `LAB2`, WAN `wan2`, "Novo objeto" em Redes remotas com `REDE_NOVA` = `172.31.0.0/24`. Ela entra
    escolhida com o selo Pendente. Envie: a VPN nasce bloqueada, e o e-mail dela vem sem o script.
15. **Regra com o túnel pendente:** em Enviar regra, `LAB1` aparece com VPN e "Pendente – chamado #N". Envie uma regra de `LAB1` para
    `ZONA_LAN`: fica bloqueada. Na seção Interfaces da localidade, `LAB1` não tem Editar nem Excluir.
16. **Sem SD-WAN:** importe numa segunda localidade de teste uma cópia do arquivo sem o bloco `config system sdwan`: a tela diz
    "Nenhuma interface WAN identificada neste firewall. Fale com a Administradora." e não deixa enviar.

### Fase 4: detalhe, chave e parâmetros

17. **Detalhe da `LAB1`** (Administradora): Identificação, Lado local, Lado remoto, Criptografia e Regras de firewall, com o nome e o
    endereço das redes.
18. **Copiar bloqueado:** sem chave, o Copiar do script está desabilitado e o motivo aparece ao lado. Digite 15 caracteres: continua.
    Digite uma chave com `?`: a mensagem diz qual caractere não pode.
19. **Gerar chave forte**, mostrar, ocultar e **Copiar chave**: 32 letras e números.
20. **Copiar o script:** o aviso diz "Script copiado com a chave". Cole num editor: a linha é `set psksecret "<a chave>"`. Na tela, a
    linha continua pendente, destacada.
21. **A chave não sai do navegador:** com a aba Rede aberta, mande uma mensagem na Conversa e mude o status para Em andamento. Busque
    a chave na aba Rede (Ctrl+F) e em Application > Local/Session Storage: nada. De volta a Detalhes, ela continua no campo.
22. **Some ao fechar:** feche e reabra o chamado, e depois troque de chamado por um link: campo vazio. O navegador não oferece
    salvar a chave.
23. **Parâmetros para o peer** da `LAB1`: gateway remoto `203.0.113.2`, IP do lado dele `198.51.100.7`, redes locais dele
    `172.20.0.0/16, 172.30.1.0/24` e remota `10.10.0.0/24`. Copie com a chave preenchida: o texto não tem a chave nem nome de objeto.
24. **`LAB2` bloqueada:** sem script e sem campo de chave, mas com os parâmetros. Gateway: "Não identificado (dinâmico ou não
    importado). Informe manualmente.". Conclua o chamado da `REDE_NOVA`: o script e o campo aparecem.
25. **Concluir a `LAB1`:** a regra do passo 15 é liberada. **Cancelar a `LAB2`:** ela some das interfaces. Se quiser ver a cascata, envie
    antes uma regra com o túnel `LAB2`: o diálogo avisa que ela também será cancelada.
26. **Cliente:** o Admin vê script, campo de chave e parâmetros; o Analista vê os detalhes e os parâmetros, sem script nem campo.
27. **Outros tipos:** copie o script de uma regra e o de um objeto: iguais a antes, sem campo de chave.
28. **Inglês e celular:** repita o 17 e o 18 com o idioma em inglês e numa tela de 375 px. Em Ajuda, veja "Como pedir uma VPN IPsec".

**Limpeza:** cancele os chamados de teste ainda abertos e exclua as localidades de teste. Os chamados ficam no histórico (excluir a
localidade não os apaga); se quiser, exclua também o cliente de teste.

## Laboratório (FortiGate 7.4.11, se houver)

Colar no console e conferir:

1. O script padrão com a chave: túnel, phase2, rotas e regras criados sem erro.
2. O script **sem** a chave (copiado do e-mail): a linha da PSK é recusada e a VPN não é criada. **Anote se as rotas blackhole entram
   mesmo assim** e, se entrarem, apague-as.
3. IKEv2 com GCM; IKEv2 com seletores por grupo; IKEv1 com seletores por sub-rede.
4. Phase1 presa a uma WAN que é membro de SD-WAN.
5. Depois de aplicado, reimportar: o túnel aparece com o selo VPN, sem "Pendente", e o nome fica bloqueado para outra VPN.

## Conferência depois do deploy

```sql
select tipo, origem, count(*) from public.interfaces group by 1, 2 order by 1, 2;
select vpn_nomes is not null as importada_na_t2, count(*) from public.localidades group by 1;
select count(*) from public.tasks where vpn_info is not null and vpn_info not like 'enc:v%';  -- esperado: 0
```

E `npm run cripto -- verificar`. As consultas do NAT estão em `docs/deploy-nat.md`.

## Reverter

Volte o deploy anterior; a 023 e a 024 podem ficar. Os chamados de VPN já abertos aparecem no código antigo sem rótulo próprio e sem
o campo de chave: o script copiado leva a linha pendente, que o FortiGate recusa. Para tirar também o banco, com o código novo fora
do ar, siga o bloco REVERSÃO no fim da `024_vpn.sql` e, só depois, o da `023_nat.sql`. Os dois começam pela consulta que diz se já
há chamados do tipo; se houver, fique com a migration.
