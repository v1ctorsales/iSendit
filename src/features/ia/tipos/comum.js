import { splitAlias } from '@/lib/interfaces';

/** Interfaces cadastradas → as opções de `faltas`. `any` não é oferecida: a pessoa escolhe no campo se quiser mesmo. */
export const opcoesDeInterface = (interfaces) =>
  interfaces
    .filter((i) => i.nome !== 'any')
    .map((i) => {
      const { nome, alias } = splitAlias(i.nome);
      return {
        valor: i.nome,
        nome,
        info: [alias, i.membros?.join(', ')].filter(Boolean).join(' · '),
        interface: i,
      };
    });
