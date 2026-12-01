import { postJson } from '@/lib/api';

/**
 * Escritas de localidades e interfaces. Mesmos endpoints e mesmo body das telas antigas:
 * - localidades: { type: 'localidades', nome | oldName/newName, empresa }
 * - interfaces:  { type: 'interfaces',  nome | oldName/newName, localidade, empresa }
 * Erros lançam Error com `status` (409 = nome duplicado no renomear).
 */

export function criarItem({ type, nome, localidade, empresa }) {
  const body = type === 'interfaces' ? { type, nome, localidade, empresa } : { type, nome, empresa };
  return postJson('/api/sendNewInterfaceOuLocalidade', body, `Erro ao adicionar ${rotulo(type)}`);
}

export function renomearItem({ type, oldName, newName, localidade, empresa }) {
  const body =
    type === 'interfaces' ? { type, oldName, newName, localidade, empresa } : { type, oldName, newName, empresa };
  return postJson('/api/updateInterfaceOuLocalidade', body, `Erro ao renomear ${rotulo(type)}`);
}

export function excluirItem({ type, nome, localidade, empresa }) {
  const body = type === 'interfaces' ? { type, nome, localidade, empresa } : { type, nome, empresa };
  return postJson('/api/deleteInterfaceOuLocalidade', body, `Erro ao excluir ${rotulo(type)}`);
}

/**
 * Importa o config do FortiGate (multipart) para a localidade.
 * A API APAGA as interfaces e os objetos atuais da localidade e grava os do arquivo.
 * Devolve { interfaces: string[], objetos: string[] }.
 */
export async function importarConfig({ file, localidade, empresa }) {
  const formData = new FormData();
  formData.append('file', file);
  formData.append('localidade', localidade);
  formData.append('empresa', empresa);
  formData.append('action', 'import');

  const response = await fetch('/api/getInterfaceOuLocalidade', { method: 'POST', body: formData });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data?.message || 'Erro ao importar o arquivo.');
    error.status = response.status;
    throw error;
  }
  return {
    interfaces: Array.isArray(data.interfaces) ? data.interfaces : [],
    objetos: Array.isArray(data.objetos) ? data.objetos : [],
  };
}

function rotulo(type) {
  return type === 'interfaces' ? 'interface' : 'localidade';
}
