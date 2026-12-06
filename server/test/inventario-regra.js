/**
 * Inventário mínimo de uma localidade para abrir regras nos testes (T0 fase 2: a regra só aceita o que existe no
 * inventário, e uma localidade sem serviço = 409 inventario_desatualizado). Objetos cifrados, como o import grava
 * (as varreduras de "nenhum texto puro" continuam valendo).
 */
import { cifrarLinha } from '../campos-cifrados.js';

let proximoId = 9000;

export function inventarioDeRegra(empresa, localidade = 'MATRIZ') {
  const linha = (nome, categoria, info) =>
    cifrarLinha('objetos', { id: proximoId++, nome, info, categoria, localidade, empresa, origem: 'import' });
  return {
    interfaces: [{ id: proximoId++, nome: 'port1', localidade, empresa, tipo: 'interface', membros: null }],
    objetos: [
      linha('all', 'endereco', 'set subnet 0.0.0.0 0.0.0.0'),
      linha('HTTPS', 'servico', 'TCP 443'),
      linha('SSH', 'servico', 'TCP 22'),
    ],
  };
}

/** Junta os inventários de várias localidades: `{ interfaces, objetos }`. */
export function inventariosDeRegra(...pares) {
  const todos = pares.map(([empresa, localidade]) => inventarioDeRegra(empresa, localidade));
  return { interfaces: todos.flatMap((i) => i.interfaces), objetos: todos.flatMap((i) => i.objetos) };
}

/**
 * Coloca no banco falso o inventário de regra da localidade, se ainda não estiver lá (só o que falta, por nome).
 * Para os testes antigos que abrem regra sem se importar com o inventário.
 */
export function garantirInventarioDeRegra(banco, empresa, localidade) {
  const { interfaces, objetos } = inventarioDeRegra(empresa, localidade);
  const tabelas = banco.tabelas;
  const temObjeto = (o) =>
    (tabelas.objetos ?? []).some(
      (x) => x.empresa === empresa && x.localidade === localidade && x.nome_hash && x.nome_hash === o.nome_hash
    );
  const temInterface = (i) =>
    (tabelas.interfaces ?? []).some((x) => x.empresa === empresa && x.localidade === localidade && x.nome === i.nome);
  (tabelas.objetos ??= []).push(...objetos.filter((o) => !temObjeto(o)));
  (tabelas.interfaces ??= []).push(...interfaces.filter((i) => !temInterface(i)));
}
