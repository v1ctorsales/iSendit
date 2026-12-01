/** Formatação dos campos de tarefa para exibição. */

const DATE_FMT = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

/** dd/mm/aaaa hh:mm (com ano). */
export function formatDate(value) {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return DATE_FMT.format(date).replace(',', '');
}

const LABELS = {
  created_at: 'Criado em',
  type: 'Tipo',
  nome: 'Nome',
  localidade: 'Localidade',
  descricao: 'Descrição',
  observacao: 'Observação',
  acao: 'Ação',
  nat: 'NAT',
  porta: 'Porta(s)',
  interface_origem: 'Interface de origem',
  interface_destino: 'Interface de destino',
  objeto_origem: 'Objetos de origem',
  objeto_destino: 'Objetos de destino',
  user: 'Usuário(s)',
  grupo: 'Grupo(s)',
  ip: 'IP',
  mascara: 'Máscara',
  fqdn: 'FQDN',
  membros: 'Membros',
  empresa_origem: 'Empresa solicitante',
  script: 'Script',
};

export function formatKey(key) {
  if (LABELS[key]) return LABELS[key];
  const text = String(key).replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1).toLowerCase();
}

/** true para 1, '1', true, 'true', 'enable', 'accept'. */
function isOn(value) {
  if (typeof value === 'string') {
    return ['1', 'true', 'enable', 'enabled', 'accept'].includes(value.trim().toLowerCase());
  }
  return value === true || value === 1;
}

/** NAT gravado como 0/1 (ou 'enable'/'disable' em dados antigos). Corrige o bug B4. */
export function formatNat(value) {
  return isOn(value) ? 'Ativado' : 'Desativado';
}

/** Ação gravada como 1 (accept) / 0 (deny). */
export function formatAcao(value) {
  return isOn(value) ? 'Permitir (accept)' : 'Negar (deny)';
}

export const isAccept = isOn;

/** Campos guardados como "a,b,c" → ['a','b','c']. */
export function splitList(value) {
  if (value === null || value === undefined) return [];
  return String(value)
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
}

export function formatValue(key, value) {
  if (value === null || value === undefined || value === '') return '';
  switch (key) {
    case 'created_at':
      return formatDate(value);
    case 'nat':
      return formatNat(value);
    case 'acao':
      return formatAcao(value);
    case 'mascara': {
      const m = String(value).replace('/', '');
      return m ? `/${m}` : '';
    }
    default:
      return String(value);
  }
}
