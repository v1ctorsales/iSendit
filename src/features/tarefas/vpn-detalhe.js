/** Campos do detalhe de um chamado de VPN (T2 fase 4), sem React (testado em vpn-detalhe.test.js). */
import { descricaoDaWan, regrasDaVpn } from '@/lib/vpn';

/**
 * Grupos do detalhe: `[{ chave, titulo, campos: [{ key, label, value, list?, wide?, mono? }] }]`, sem os campos vazios. As
 * redes aparecem com os nomes escolhidos e, num campo à parte, os CIDRs (um grupo expande em vários).
 */
export function gruposDaVpn(task, t) {
  const info = task.vpnInfo;
  const { wan, fase1, fase2 } = info;
  const d = (chave, vars) => t(`tarefas.detalheVpn.${chave}`, vars);
  const campo = (key, value, extra) => ({ key, label: d(`campos.${key}`), value: value ?? '', ...extra });
  const mono = { mono: true };
  const lista = { list: true };
  const larga = { wide: true };

  const grupos = {
    identificacao: [
      campo('nome', task.nome, mono),
      campo('localidade', task.localidade),
      campo('descricao', task.descricao, larga),
      campo('observacao', task.observacao, larga),
    ],
    local: [
      campo('wan', [wan.interface, descricaoDaWan(wan)].join(' · '), { ...mono, ...larga }),
      campo('redesLocais', info.redesLocais, lista),
      campo('cidrLocais', info.cidrLocais, lista),
    ],
    remoto: [
      campo('peer', info.peer, { ...mono, ...larga }),
      campo('redesRemotas', info.redesRemotas, lista),
      campo('cidrRemotas', info.cidrRemotas, lista),
    ],
    cripto: [
      campo('ike', info.ike === 1 ? '1 (main mode)' : String(info.ike)),
      campo('dpd', info.dpd, mono),
      campo('fase1', `${fase1.proposta} · DH ${fase1.dh} · ${fase1.keylife} s`, mono),
      campo(
        'fase2',
        `${fase2.proposta} · ${fase2.pfs ? `PFS DH ${fase2.dh}` : d('semPfs')} · ${fase2.keylife} s`,
        mono
      ),
      campo('seletores', d(info.seletores === 'especificos' ? 'seletoresEspecificos' : 'seletoresTodos'), larga),
    ],
    regras: info.gerarRegras
      ? [
          campo('regras', regrasDaVpn(task.nome), lista),
          campo('interfaceLocal', info.interfaceLocal, mono),
          campo('servicos', info.servicos, lista),
        ]
      : [campo('regras', d('semRegras'), larga)],
  };

  return Object.entries(grupos).map(([chave, campos]) => ({
    chave,
    titulo: d(`grupos.${chave}`),
    campos: campos.filter((c) => c.value.length > 0),
  }));
}
