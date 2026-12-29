import { useMemo, useState } from 'react';
import { Plus } from 'lucide-react';
import { mergeTokens, resolvedorDeNomes } from '@/components/forms/chips';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n';
import { sugestoesDoCampo } from '@/lib/inventario';
import { NovoObjetoPainel } from './novo-objeto-painel';
import { contextoDoCampo } from './novo-objeto';

/**
 * Campos de chips restritos ao inventário da localidade, com o pedido de um objeto novo sem sair da tela. Usado pelos
 * formulários de regra e de VPN (T2).
 *
 * - campos (constante do módulo): `[{ chave, id, campo, pedir }]`: chave no estado (o texto pendente fica em
 *   `<chave>Text`), id do campo, categoria (src/lib/inventario.js) e o tipo sugerido no painel (null = não se pede).
 * - form / set(chave)(valor): o estado da tela; objetos: `useObjetos`; aceitar (memoizado): filtro extra das sugestões.
 * - conversaIa: conversa do Pedir com IA que originou o pedido (selo do chamado do objeto).
 * - tela: 'regra' | 'vpn' (textos). onCriado(contexto, enviado): o chamado do objeto foi criado pelo painel.
 *
 * Devolve `sugestoes` e `lists` (o que entra no pedido) por chave, `rejeitados` (texto que não existe) por id,
 * `restrito(cfg)` (props do ChipsInput), `comNovoObjeto(cfg, controle)`, `pedirAbaixo(cfg)`, `abrirPainel(cfg, texto, opener,
 * extra)` (`extra`: tipo e valores já conhecidos, no `contexto`) e `painel` (o elemento, a ser
 * posto FORA do <form>: o submit do painel subiria pelo portal até o onSubmit da tela).
 */
export function useCamposDoInventario({
  campos,
  form,
  set,
  objetos,
  aceitar,
  tela,
  onCriado,
  dicaPendente,
  conversaIa,
}) {
  const { t } = useI18n();
  const semLocalidade = !form.localidade;

  // Sugestões e resolvedor de cada campo (o que entra é o nome exato do inventário).
  const sugestoes = useMemo(
    () =>
      Object.fromEntries(
        campos.map(({ chave, campo }) => {
          const lista = sugestoesDoCampo(objetos.data, campo);
          return [chave, aceitar ? lista.filter(aceitar) : lista];
        })
      ),
    [campos, objetos.data, aceitar]
  );
  const resolvers = useMemo(
    () =>
      Object.fromEntries(
        Object.entries(sugestoes).map(([chave, lista]) => [chave, resolvedorDeNomes(lista.map((o) => o.nome))])
      ),
    [sugestoes]
  );

  // Chips + texto ainda pendente no campo, dividido por vírgula (corrige B15); só o que existe no inventário.
  const merged = useMemo(
    () =>
      Object.fromEntries(
        campos.map(({ chave }) => [
          chave,
          mergeTokens(form[chave], form[`${chave}Text`], { resolve: resolvers[chave] }),
        ])
      ),
    [campos, form, resolvers]
  );
  const lists = useMemo(
    () => Object.fromEntries(Object.entries(merged).map(([chave, m]) => [chave, m.value])),
    [merged]
  );
  // Texto que não existe no inventário (só depois de carregar os objetos), por id do campo.
  const rejeitados = Object.fromEntries(
    campos
      .filter(({ chave }) => !objetos.loading && merged[chave].rejected.length)
      .map(({ chave, id }) => [id, merged[chave].rejected])
  );

  /**
   * Painel Novo objeto (T1 fase 3): `contexto` do campo que abriu (tipo sugerido, nome da pesquisa, quem abriu) e uma
   * `chave` nova a cada abertura (o formulário do painel recomeça; o da tela não muda).
   */
  const [painel, setPainel] = useState(null);
  const abrirPainel = (cfg, texto, opener, extra) =>
    setPainel((p) => ({
      aberto: true,
      chave: (p?.chave ?? 0) + 1,
      contexto: { ...contextoDoCampo(cfg, texto), opener, ...extra },
    }));
  const fecharPainel = () => setPainel((p) => (p ? { ...p, aberto: false } : p));

  /** Botão que abre o painel (a mensagem "Objeto não encontrado" e o aviso abaixo do campo). */
  const botaoAbrirPainel = (cfg, texto) => (
    <button
      type="button"
      onClick={(e) => abrirPainel(cfg, texto, e.currentTarget)}
      className="inline-flex items-center gap-1 rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-[3px] focus-visible:ring-ring/50"
    >
      <Plus className="size-3.5" aria-hidden="true" />
      {t('formularios.regra.abrirNovoObjeto')}
    </button>
  );

  /** Conteúdo da lista quando a pesquisa não acha nada. */
  function conteudoNaoEncontrado(cfg, texto) {
    if (!cfg.pedir) return t('formularios.regra.naoEncontradoInventario');
    return (
      <div className="grid gap-2">
        <p>{t(`formularios.${tela}.objetoNaoEncontrado`)}</p>
        {botaoAbrirPainel(cfg, texto)}
      </div>
    );
  }

  /** Abaixo do campo (alcançável pelo teclado): o pedido do objeto quando sobrou texto que não existe. */
  const pedirAbaixo = (cfg) =>
    cfg.pedir && rejeitados[cfg.id] ? (
      <p className="text-xs text-muted-foreground">
        {t('formularios.regra.solicitarCriacao')} {botaoAbrirPainel(cfg, form[`${cfg.chave}Text`])}
      </p>
    ) : null;

  /** Controle com o botão Novo objeto ao lado. */
  const comNovoObjeto = (cfg, controle) => (
    <div className="flex min-w-0 items-start gap-2">
      <div className="min-w-0 flex-1">{controle}</div>
      <Button
        type="button"
        variant="outline"
        className="h-10 shrink-0 gap-1.5 px-3"
        disabled={semLocalidade}
        onClick={(e) => abrirPainel(cfg, form[`${cfg.chave}Text`], e.currentTarget)}
        aria-label={t('formularios.regra.novoObjetoAria', {
          campo: t(`formularios.regra.campoNovoObjeto.${cfg.chave}`),
        })}
      >
        <Plus aria-hidden="true" />
        <span className="hidden sm:inline">{t('formularios.regra.novoObjeto')}</span>
      </Button>
    </div>
  );

  /** Props comuns dos ChipsInput restritos. */
  const restrito = (cfg) => ({
    id: cfg.id,
    value: form[cfg.chave],
    onChange: set(cfg.chave),
    inputValue: form[`${cfg.chave}Text`],
    onInputValueChange: set(`${cfg.chave}Text`),
    suggestions: sugestoes[cfg.chave],
    allowFreeText: false,
    loading: !semLocalidade && objetos.loading,
    disabled: semLocalidade,
    emptyText: t('formularios.regra.inventarioVazio'),
    notFound: (texto) => conteudoNaoEncontrado(cfg, texto),
    dicaPendente,
  });

  return {
    sugestoes,
    lists,
    rejeitados,
    restrito,
    comNovoObjeto,
    pedirAbaixo,
    abrirPainel,
    painel: painel && (
      <NovoObjetoPainel
        key={painel.chave}
        aberto={painel.aberto}
        contexto={painel.contexto}
        localidade={form.localidade}
        tela={tela}
        conversaIa={conversaIa}
        onCriado={(enviado) => onCriado(painel.contexto, enviado)}
        onFechar={fecharPainel}
      />
    ),
  };
}
