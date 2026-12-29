/** Nome sugerido para a regra (Pedir com IA), testado em conversa-estado.test.js. */
import { cortarNome } from './nome-livre';

const paraNome = (texto) =>
  String(texto)
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toUpperCase()
    .replace(/[^A-Z0-9.]+/g, '_')
    .replace(/^_+|_+$/g, '');

const MAX_NOME = 35;
const MAX_SERVICO = 12;

/** `LIBERA_SRV_TOTVS_01_HTTPS` (ou `BLOQUEIA_…`), até 35 caracteres. '' sem destino ou sem serviço. */
export function nomeSugerido({ action, destino, servico }) {
  if (!destino || !servico) return '';
  const prefixo = action === 'deny' ? 'BLOQUEIA' : 'LIBERA';
  const fim = cortarNome(paraNome(servico), MAX_SERVICO);
  const meio = cortarNome(paraNome(destino), MAX_NOME - prefixo.length - fim.length - 2);
  return [prefixo, meio, fim].filter(Boolean).join('_');
}
