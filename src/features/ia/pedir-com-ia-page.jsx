import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Bookmark, Loader2, RotateCcw } from 'lucide-react';
import { CampoLocalidade } from '@/components/forms/campo-localidade';
import { focusField } from '@/components/forms/field-utils';
import { InlineError } from '@/components/forms/form-layout';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { Button } from '@/components/ui/button';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { AvisoAmbar } from '@/features/configuracoes/aviso-ambar';
import { useMe, useSemLocalidadesTexto } from '@/features/conta/queries';
import {
  useInterfaces,
  useInventarioStatus,
  useLocalidades,
  useObjetos,
  usePrefetchLocalidade,
} from '@/features/rede/hooks';
import { useMediaQuery } from '@/hooks/use-media-query';
import { useI18n } from '@/i18n';
import { splitAlias } from '@/lib/interfaces';
import { tirarSegredos } from '@/lib/segredos';
import { cn } from '@/lib/utils';
import { ApelidosSheet } from './apelidos-sheet';
import { Compositor, Inicio } from './compositor';
import { Confirmacao } from './confirmacao';
import {
  blocosDaResposta,
  CONVERSA_INICIAL,
  conversaReducer,
  ehConfirmacao,
  iaFora,
  ID_MENSAGEM,
  MAX_MENSAGEM,
  mudancasDaEscolha,
  naoUsadosDe,
  perguntasAbertas,
  perguntaSuperada,
  prepararResposta,
  proximoPasso,
  respostaSemPedido,
  temConversa,
  valoresDoObjeto,
} from './conversa-estado';
import { Bolha, BotoesDeTipo, Criado, NaoUsados, Passo, PassosFeitos, Resposta } from './mensagem';
import { useConversarIa, useSalvarApelido } from './mutations';
import { useNomeSugerido } from './nome-livre';
import { Rolagem } from './rolagem';
import { ehTipo, IDS, TIPOS, useFormularios } from './tipos';
import { useAvisoAoSair } from './use-aviso-ao-sair';
import { usePainel } from './use-painel';

const TEMPO_DO_REALCE = 4000;

/**
 * Pedir com IA (025, /pedir-com-ia): a conversa ocupa a tela até o tipo do pedido ser entendido. Aí o
 * formulário dele entra ao lado, preenchido, e quem cria é o botão do formulário. Os tipos vêm do registro (./tipos).
 * Só com o recurso ligado pela administradora. Se ela desligar com a página aberta, o formulário fica.
 */
export function PedirComIaPage() {
  const { t } = useI18n();
  const me = useMe();
  const ativa = me.data?.ia.ativa === true;
  const [abriu, setAbriu] = useState(false);
  if (ativa && !abriu) setAbriu(true);

  if (abriu) return <PedirComIa desligada={!ativa} />;
  return (
    <PageContainer size="md">
      <PageHeader title={t('ia.titulo')} />
      {me.data ? (
        <div className="grid justify-items-start gap-3">
          <h2 className="text-lg font-medium">{t('ia.desligada.titulo')}</h2>
          <p className="text-sm text-muted-foreground">{t('ia.desligada.texto')}</p>
          <Button asChild className="h-11 sm:h-9">
            <Link to="/firewall">{t('ia.desligada.botao')}</Link>
          </Button>
        </div>
      ) : me.isError ? (
        <InlineError message={me.error.message} onRetry={me.refetch} />
      ) : (
        <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
          {t('app.carregando')}
        </p>
      )}
    </PageContainer>
  );
}

function PedirComIa({ desligada }) {
  const { t, locale } = useI18n();
  const lg = useMediaQuery('(min-width: 1024px)');
  const toque = useMediaQuery('(pointer: coarse)');
  const [aba, setAba] = useState('conversa');
  const [texto, setTexto] = useState('');
  const [enviando, setEnviando] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const [apelidosAbertos, setApelidosAbertos] = useState(false);
  const [conversa, conversaDispatch] = useReducer(conversaReducer, CONVERSA_INICIAL);
  const { mutateAsync: conversar } = useConversarIa();
  const { mutateAsync: salvarApelido } = useSalvarApelido();
  const seq = useRef(0);
  // Muda ao recomeçar: a resposta que chegar depois é da conversa anterior e é descartada.
  const geracao = useRef(0);
  const { mensagens } = conversa;

  /* ---------------- Localidade: uma só, para a conversa e todos os formulários ---------------- */

  const [localidade, setLocalidade] = useState('');
  const localidades = useLocalidades();
  const semLocalidadesTexto = useSemLocalidadesTexto();
  const prefetchLocalidade = usePrefetchLocalidade();
  const interfaces = useInterfaces(localidade);
  const objetos = useObjetos(localidade);
  const inventario = useInventarioStatus(localidade);
  const desatualizado = Boolean(localidade) && inventario.data?.temServicos === false;
  const rede = {
    form: { localidade },
    localidades,
    semLocalidadesTexto,
    prefetchLocalidade,
    desatualizado,
    interfaces,
    objetos,
  };

  /* ---------------- O formulário ao lado ---------------- */

  const painel = usePainel();
  const { aberto, tipo: naTela, fase } = painel;
  const nomeDaAba = (id) => t(`ia.tipos.${id}.aba`);
  const ondeDe = (id) => (lg || !id ? t('ia.ondeLado') : t('ia.ondeAba', { aba: nomeDaAba(id) }));
  const abrir = (id) => {
    if (aberto !== id) setAnuncio(t('ia.abriu', { tipo: nomeDaAba(id), onde: ondeDe(id) }));
    painel.abrir(id);
  };

  /** No toque, focar o campo abriria o teclado do aparelho: só com mouse ou teclado físico. */
  const focarMensagem = useCallback(() => {
    if (!toque) setTimeout(() => document.getElementById(ID_MENSAGEM)?.focus(), 0);
  }, [toque]);

  // Tudo como está quando uma resposta chega (a pessoa pode ter mexido na tela enquanto esperava).
  const atual = useRef(null);

  /** Conversa nova, com a tela inteira. `primeira`: a mensagem que a abre. */
  const recomecar = (primeira) => {
    geracao.current += 1;
    for (const id of IDS) atual.current.formularios[id].reset();
    setEnviando(false);
    setAnuncio('');
    setAba('conversa');
    painel.fechar();
    conversaDispatch({ type: 'recomecar', id: `n${geracao.current}`, primeira });
    focarMensagem();
  };

  const formularios = useFormularios((tipo) => ({
    conversaIa: conversa.conversaId,
    onCriado: (r) => {
      const varios = atual.current.mensagens.some((m) => m.resposta?.ativo === tipo && m.resposta.variasRegras);
      recomecar({ criado: { id: r?.taskId, numero: r?.numero, varios } });
    },
    onObjetoDoTermo: ({ id, bloco }, { nome, resposta }, cabe) => {
      if (cabe) preencher(tipo, mudancasDaEscolha(TIPOS[tipo], bloco, { nome }));
      const escolha = { nome, pedido: true, numero: resposta?.numero };
      conversaDispatch({ type: 'escolheu', id, chave: bloco.chave, escolha });
    },
    onLocalidadePerdida: () => {
      escolherLocalidade('');
      conversaDispatch({ type: 'encerrou' });
    },
  }));
  const T = aberto ? TIPOS[aberto] : null;
  const formulario = aberto ? formularios[aberto] : null;
  const preenchido = (id) => TIPOS[id].preenchido(formularios[id].form);

  useEffect(() => {
    atual.current = { aberto, formularios, mensagens, interfaces: interfaces.data };
  });

  function preencher(id, mudancas, removidos) {
    formularios[id].dispatch({ type: 'aplicarIa', mudancas, removidos });
  }
  const escolherLocalidade = (value) => {
    setLocalidade(value);
    for (const id of IDS) formularios[id].dispatch({ type: 'localidade', value });
  };

  // Uma localidade só: já escolhida.
  const unica = localidades.data.length === 1 ? localidades.data[0].nome : null;
  if (unica && !localidade) setLocalidade(unica);
  useEffect(() => {
    if (!localidade) return;
    for (const id of IDS) atual.current.formularios[id].dispatch({ type: 'localidade', value: localidade });
  }, [localidade]);

  // O destaque dos campos recém-preenchidos é breve e só começa com o painel parado.
  const { seq: realce, campos: realcados } = formulario?.form.ia.recentes ?? { seq: 0, campos: [] };
  const parado = fase === 'aberto';
  useEffect(() => {
    if (!realcados.length || !parado) return undefined;
    const fim = setTimeout(() => atual.current.formularios[aberto].dispatch({ type: 'fimDoRealce' }), TEMPO_DO_REALCE);
    return () => clearTimeout(fim);
  }, [realce, realcados, parado, aberto]);

  useNomeSugerido(T, formulario);

  /* ---------------- Recomeçar, trocar de localidade e sair ---------------- */

  const temAlgo = temConversa(conversa) || IDS.some(preenchido);
  const [confirmar, setConfirmar] = useState(null);
  const trocarLocalidade = (value) => {
    if (value === localidade) return;
    if (localidade && temAlgo) setConfirmar({ tipo: 'trocarLocalidade', localidade: value });
    else escolherLocalidade(value);
  };
  const navigate = useNavigate();
  useAvisoAoSair(temAlgo || Boolean(texto.trim()), (destino) => setConfirmar({ tipo: 'sair', destino }));
  const aoConfirmar = () => {
    if (confirmar.tipo === 'sair') {
      navigate(confirmar.destino);
      return;
    }
    recomecar(confirmar.primeira);
    if (confirmar.tipo === 'trocarLocalidade') escolherLocalidade(confirmar.localidade);
  };

  /* ---------------- Mensagens ---------------- */

  const semIa = desligada || conversa.semCota;
  const semEnvio = !localidade || semIa || desatualizado || interfaces.loading;
  const novoId = () => `m${(seq.current += 1)}`;

  /** Uma chamada da conversa: a resposta, ou null se falhou (o erro vai para a conversa) ou se ela já é de outra conversa. */
  const chamar = async (id, pedido, aoFalhar) => {
    const minha = geracao.current;
    setEnviando(true);
    try {
      const conversaId = conversa.encerrada ? null : conversa.conversaId;
      const recebida = await conversar({ localidade, conversaId, ...pedido });
      return minha === geracao.current ? recebida : null;
    } catch (err) {
      if (minha !== geracao.current) return null;
      const ate = err.code === 'ia_limite' && err.segundos ? Date.now() + err.segundos * 1000 : null;
      const erro = { code: err.code, texto: err.message || t('app.erros.conversarIa'), ate };
      conversaDispatch({ type: 'falhou', id, erro });
      aoFalhar?.(erro);
      return null;
    } finally {
      if (minha === geracao.current) setEnviando(false);
    }
  };

  /** A resposta é do tipo `tipo`: preenche o formulário dele, que entra na tela se ainda não estava. */
  const aplicar = (id, tipo, recebida, tirouSegredo) => {
    const agora = atual.current;
    const resposta = prepararResposta(
      TIPOS[tipo],
      agora.formularios[tipo].form,
      recebida,
      agora.interfaces,
      agora.aberto !== tipo
    );
    preencher(tipo, resposta.mudancas, resposta.removidos);
    abrir(tipo);
    conversaDispatch({ type: 'respondeu', id, resposta, tirouSegredo });
  };

  const lerComo = (id, tipo, conversaId, aoFalhar) =>
    chamar(id, { ...(conversaId && { conversaId }), interpretarComo: { tipo, modo: 'trocar' } }, aoFalhar);

  const receber = async (id, recebida, tirouSegredo) => {
    const { aberto: naHora, formularios: doMomento } = atual.current;
    const { tipoSugerido, tipoDetectado, conversaId } = recebida;
    // O servidor estava em outro tipo, e a mensagem é do formulário que está na tela.
    if (ehTipo(tipoSugerido) && (tipoSugerido === naHora || !naHora)) {
      const relida = await lerComo(`${id}-b`, tipoSugerido, conversaId);
      if (relida) aplicar(id, tipoSugerido, relida, tirouSegredo);
      return;
    }
    const outro = ehTipo(tipoDetectado) && naHora && tipoDetectado !== naHora;
    let resposta;
    if (ehTipo(tipoSugerido)) resposta = respostaSemPedido(recebida, { sugerido: tipoSugerido });
    else if (outro && TIPOS[naHora].preenchido(doMomento[naHora].form)) {
      // Já lida como o outro tipo: fica guardada até a pessoa decidir.
      resposta = respostaSemPedido(recebida, { sugerido: tipoDetectado, guardada: recebida });
    } else if (ehTipo(tipoDetectado)) {
      aplicar(id, tipoDetectado, recebida, tirouSegredo);
      return;
    } else resposta = respostaSemPedido(recebida);
    conversaDispatch({ type: 'respondeu', id, resposta, tirouSegredo });
  };

  const enviar = async () => {
    if (!texto.trim() || enviando || semEnvio) return;
    // ⚠ Senhas e chaves saem aqui, antes de a mensagem aparecer, ser guardada ou deixar o navegador. Os nomes do inventário
    // não são segredos.
    const doInventario = [...objetos.data, ...interfaces.data].map((o) => splitAlias(o.nome).nome);
    const { texto: limpa, tirou } = tirarSegredos(texto.trim(), doInventario);
    const mensagem = limpa.slice(0, MAX_MENSAGEM);
    const id = novoId();
    const perguntou = Boolean(mensagens.findLast((m) => m.de === 'isendit' && !m.erro)?.resposta?.pergunta);
    setTexto('');
    conversaDispatch({ type: 'enviou', id, texto: mensagem });
    if (aberto && mensagens.some((m) => m.resposta) && ehConfirmacao(mensagem, perguntou)) {
      conversaDispatch({ type: 'confirmou', id });
      return;
    }
    const recebida = await chamar(id, { mensagem, formularioIntocado: !aberto || !preenchido(aberto) }, () =>
      // O que a pessoa escreveu volta para o campo (junto com o que ela já tiver digitado depois).
      setTexto((novo) => (novo.trim() ? `${mensagem}\n${novo}`.slice(0, MAX_MENSAGEM) : mensagem))
    );
    if (recebida) await receber(id, recebida, tirou);
  };

  /** A pessoa disse qual é o tipo. Sem IA (ou sem conversa para reler), o formulário entra como está. */
  const escolherTipo = async (tipo, id = novoId()) => {
    focarMensagem();
    if (semIa || !conversa.conversaId || conversa.encerrada) {
      abrir(tipo);
      return;
    }
    conversaDispatch({ type: 'enviou', id });
    const relida = await lerComo(id, tipo, null, ({ code }) => iaFora(code) && abrir(tipo));
    if (relida) aplicar(id, tipo, relida);
  };

  const irPara = (id) => {
    const alvo = id ?? T.idDoCampo('nome');
    setAba('formulario');
    // Depois de a aba aparecer (no celular, o campo ainda está escondido agora).
    setTimeout(() => (T.irPara ? T.irPara(formulario, alvo) : focusField(alvo)), 50);
  };

  const acoesDe = ({ id, resposta }) => {
    const escolheu = (bloco, escolha) => conversaDispatch({ type: 'escolheu', id, chave: bloco.chave, escolha });
    return {
      escolher: (bloco, opcao) => {
        if (opcao) preencher(aberto, mudancasDaEscolha(T, bloco, opcao));
        else preencher(aberto, [], [{ campo: bloco.campo, termo: bloco.termo }]);
        escolheu(bloco, { nome: opcao?.nome ?? null, rotulo: opcao?.rotulo });
        focarMensagem();
      },
      pedirObjeto: (bloco, opener) => {
        const cfg = T.chips.find((c) => c.chave === bloco.campo);
        formulario.abrirNovoObjeto(cfg, '', opener, {
          ...valoresDoObjeto(bloco.novoObjeto, bloco.termo),
          origem: { id, bloco },
          aoVoltar: focarMensagem,
        });
      },
      irParaCampo: (campo) => irPara(T.idDoCampo(campo)),
      lembrar: async (bloco, apelido) => {
        try {
          await salvarApelido({ localidade, ...apelido });
          conversaDispatch({ type: 'lembrou', id, chave: bloco.chave });
        } catch {
          // O toast é da mutation; o botão continua ali.
        }
      },
      escolherTipo,
      trocar: (bloco) => {
        escolheu(bloco, { trocou: true });
        if (resposta.guardada) {
          aplicar(novoId(), bloco.para, resposta.guardada);
          focarMensagem();
        } else escolherTipo(bloco.para);
      },
      continuar: (bloco) => {
        escolheu(bloco, { continuou: true });
        focarMensagem();
      },
      pedirNoPainel: async (bloco, opener) => {
        const outroId = novoId();
        if (!resposta.guardada) conversaDispatch({ type: 'enviou', id: outroId });
        const lida =
          resposta.guardada ?? (await chamar(outroId, { interpretarComo: { tipo: bloco.para, modo: 'painel' } }));
        // Enquanto esperava, a pessoa pode ter criado a tarefa ou trocado de formulário.
        if (!lida || atual.current.aberto !== aberto) return;
        const { tipo, nome, valores } = TIPOS[bloco.para].paraPainel(lida.mudancas);
        setAnuncio(t('ia.trocar.painel'));
        atual.current.formularios[aberto].abrirNovoObjeto({ chave: null, campo: null, pedir: tipo }, '', opener, {
          nome,
          valores,
          origem: { id, bloco },
          aoVoltar: focarMensagem,
        });
      },
      usarExistente: ({ nome }) => {
        const primeira = { existe: nome };
        // Um rascunho de outro tipo também se perderia.
        if (IDS.some((outro) => outro !== aberto && preenchido(outro))) setConfirmar({ tipo: 'recomecar', primeira });
        else recomecar(primeira);
      },
      criarOutro: (bloco) => {
        escolheu(bloco, { criar: true });
        focarMensagem();
      },
      dispensar: (termos) => conversaDispatch({ type: 'dispensou', termos }),
    };
  };

  const vistas = useMemo(
    () =>
      mensagens.map((m) => {
        if (!m.resposta) return { m, tipo: null, blocos: [], superadas: new Set(), abertas: [] };
        const { ativo } = m.resposta;
        const onde = lg || !ativo ? t('ia.ondeLado') : t('ia.ondeAba', { aba: t(`ia.tipos.${ativo}.aba`) });
        const blocos = blocosDaResposta(t, ativo ? TIPOS[ativo] : null, m.resposta, onde);
        // Pergunta de um pedido que não está na tela não aceita clique.
        const velha = (b) => ativo && (ativo !== aberto || perguntaSuperada(mensagens, m.id, b));
        const superadas = new Set(blocos.filter((b) => b.chave && velha(b)).map((b) => b.chave));
        const abertas = ativo
          ? perguntasAbertas(TIPOS[ativo], blocos, m.escolhas).filter((b) => !superadas.has(b.chave))
          : [];
        return { m, tipo: ativo, blocos, superadas, abertas };
      }),
    [mensagens, t, lg, aberto]
  );
  // Um erro não tira a vez da última pergunta.
  const ultima = vistas.findLast((v) => !v.m.erro);
  const respondida = ultima?.m.escolhas?.trocar;
  const comPasso =
    T &&
    localidade &&
    !enviando &&
    !T.bloqueado(formulario) &&
    (ultima?.m.confirmacao || ultima?.tipo === aberto || (respondida && !respondida.trocou));
  const esperando = vistas.some((v) => v.abertas.some((b) => b.tipo !== 'naoEncontrado'));
  const faltas = T ? T.faltas(formulario, t) : [];
  const passo = comPasso ? proximoPasso(T, faltas, ultima.abertas, esperando) : null;
  const avisoDoPasso = () => {
    const campos = passo?.tipo === 'pronta' ? T.interfaces : [passo?.campo];
    return campos.map((c) => c && T.avisoDoCampo?.(t, formulario.form, c)).find(Boolean);
  };
  const escolherInterface = (campo, valor) => {
    preencher(aberto, [{ campo, termo: '', situacao: 'preenchido', nomes: [valor], escolha: true }]);
    conversaDispatch({ type: 'escolheu', id: ultima.m.id, chave: `passo:${campo}`, escolha: { nome: valor } });
    focarMensagem();
  };
  const naoUsados = T ? naoUsadosDe(conversa.naoUsados, aberto, formulario.form, objetos.data) : [];
  const dispensar = (termos) => conversaDispatch({ type: 'dispensou', termos });

  const resto = (m) => {
    const feitos = Object.entries(m.escolhas)
      .filter(([chave]) => chave.startsWith('passo:'))
      .map(([chave, { nome }]) => [chave.slice('passo:'.length), nome]);
    const comOPasso = passo && m === ultima.m && !(m.confirmacao && passo.tipo === 'pronta');
    return (
      <>
        {T && <PassosFeitos T={TIPOS[m.resposta?.ativo ?? aberto]} feitos={feitos} />}
        {comOPasso && (
          <Passo
            T={T}
            passo={passo}
            aviso={avisoDoPasso()}
            extra={T.aoFicarPronta?.(t, formulario)}
            onde={ondeDe(aberto)}
            comVer={!lg}
            onInterface={escolherInterface}
            onIr={irPara}
          />
        )}
      </>
    );
  };

  const motivoSemEnvio = desligada
    ? null
    : !localidade
      ? t('ia.escolhaLocalidade')
      : conversa.semCota
        ? t('ia.semCota')
        : null;
  const direto = !aberto && Boolean(localidade) && (conversa.semSaida || desligada);
  const comAbas = Boolean(naTela) && !lg;
  /** Sem as abas na tela, cada lado é só uma região com nome. */
  const papel = (rotulo) =>
    comAbas ? {} : { role: 'region', 'aria-label': rotulo, 'aria-labelledby': undefined, tabIndex: undefined };
  const { Formulario } = TIPOS[naTela] ?? {};

  return (
    <div className="flex h-[calc(100svh-3.5rem)] min-w-0 flex-col md:h-svh">
      <div className="grid shrink-0 gap-3 border-b px-4 py-3 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <h1 className="text-xl font-semibold tracking-tight lg:text-2xl">{t('ia.titulo')}</h1>
            <p className="hidden text-sm text-muted-foreground sm:block">{t('ia.descricao')}</p>
          </div>
          <Button
            type="button"
            variant="ghost"
            className="h-11 shrink-0 sm:h-9"
            disabled={!localidade}
            onClick={() => setApelidosAbertos(true)}
            aria-label={t('ia.apelidos.botao')}
          >
            <Bookmark aria-hidden="true" />
            <span className="hidden sm:inline">{t('ia.apelidos.botao')}</span>
          </Button>
          <Button
            type="button"
            variant="ghost"
            className="h-11 shrink-0 sm:h-9"
            disabled={!temAlgo && !aberto}
            onClick={() => (temAlgo ? setConfirmar({ tipo: 'recomecar' }) : recomecar())}
            aria-label={t('ia.recomecar.botao')}
          >
            <RotateCcw aria-hidden="true" />
            <span className="hidden sm:inline">{t('ia.recomecar.botao')}</span>
          </Button>
        </div>
        <div className="grid gap-2">
          <CampoLocalidade id="ia-localidade" rede={rede} onChange={trocarLocalidade} />
          {desligada && <AvisoAmbar>{t('ia.desligada.noMeio')}</AvisoAmbar>}
        </div>
      </div>
      <p role="status" className="sr-only">
        {anuncio}
      </p>

      <Tabs value={aba} onValueChange={setAba} onAnimationEnd={painel.onAnimationEnd} className="min-h-0 flex-1 gap-0">
        {naTela && (
          <TabsList
            data-fase={fase}
            className="ia-abas mx-4 mt-3 h-11 w-auto shrink-0 sm:mx-6 lg:hidden"
            aria-label={t('ia.abas.rotulo')}
          >
            <TabsTrigger value="conversa">{t('ia.abas.conversa')}</TabsTrigger>
            <TabsTrigger value="formulario">
              {nomeDaAba(naTela)}
              {faltas.length > 0 && (
                <span className="rounded-full bg-secondary px-1.5 text-xs text-secondary-foreground">
                  {t('ia.abas.faltam', { n: faltas.length })}
                </span>
              )}
            </TabsTrigger>
          </TabsList>
        )}

        <div className="@container flex min-h-0 flex-1">
          <TabsContent
            value="conversa"
            forceMount
            {...papel(t('ia.abas.conversa'))}
            className="flex min-h-0 min-w-0 flex-1 flex-col max-lg:data-[state=inactive]:hidden"
          >
            <Rolagem mensagens={`${geracao.current}-${mensagens.length}-${enviando}`} passo={JSON.stringify(passo)}>
              {!mensagens.length && (
                <Inicio
                  disabled={!localidade || desligada}
                  onExemplo={(exemplo) => {
                    setTexto(exemplo);
                    setTimeout(() => document.getElementById(ID_MENSAGEM)?.focus(), 0);
                  }}
                />
              )}
              <ol role="log" aria-live="polite" aria-label={t('ia.conversa')} className="grid grid-cols-1 gap-3">
                {vistas.map(({ m, tipo, blocos, superadas }) => {
                  if (m.de === 'eu')
                    return (
                      <Bolha key={m.id} minha>
                        <p className="whitespace-pre-wrap">{m.texto}</p>
                      </Bolha>
                    );
                  if (m.erro) return <Erro key={m.id} erro={m.erro} locale={locale} />;
                  if (m.criado) return <Criado key={m.id} criado={m.criado} />;
                  if (m.existe)
                    return (
                      <Bolha key={m.id}>
                        <p>{t('ia.jaExiste.usado', { nome: m.existe })}</p>
                      </Bolha>
                    );
                  if (m.confirmacao)
                    return (
                      <Bolha key={m.id}>
                        <p>{t('ia.confirmacao', { onde: ondeDe(aberto) })}</p>
                        {resto(m)}
                      </Bolha>
                    );
                  return (
                    <Resposta
                      key={m.id}
                      T={tipo ? TIPOS[tipo] : null}
                      form={tipo ? formularios[tipo].form : null}
                      mensagem={m}
                      blocos={blocos}
                      superadas={superadas}
                      contexto={{
                        aberto,
                        ehUltima: m === ultima.m,
                        ocupado: enviando,
                        onde: ondeDe(tipo),
                        naoUsados: tipo === aberto ? naoUsados : [],
                      }}
                      acoes={acoesDe(m)}
                    >
                      {resto(m)}
                    </Resposta>
                  );
                })}
                {enviando && (
                  <Bolha>
                    <span className="flex items-center gap-2 text-muted-foreground">
                      <Loader2 className="size-4 motion-safe:animate-spin" aria-hidden="true" />
                      {t('ia.interpretando')}
                    </span>
                  </Bolha>
                )}
              </ol>
              {direto && (
                <div className="grid gap-2 text-sm">
                  <p className="font-medium">{t('ia.preenchaDireto')}</p>
                  <BotoesDeTipo rotulo={t('ia.preenchaDireto')} onTipo={abrir} />
                </div>
              )}
            </Rolagem>
            <Compositor
              texto={texto}
              onTexto={setTexto}
              onEnviar={enviar}
              toque={toque}
              motivo={motivoSemEnvio}
              bloqueado={!localidade || desligada}
              podeEnviar={!enviando && !semEnvio}
            />
          </TabsContent>

          {naTela && (
            <TabsContent
              value="formulario"
              forceMount
              {...papel(t(`ia.tipos.${naTela}.nome`))}
              data-fase={fase}
              inert={fase === 'fechando' ? '' : undefined}
              className="ia-painel flex min-h-0 min-w-0 shrink-0 flex-none flex-col max-lg:w-full max-lg:data-[state=inactive]:hidden"
            >
              <div
                key={naTela}
                className={cn(
                  'flex min-h-0 flex-1 flex-col lg:w-[60cqw] lg:border-l',
                  painel.trocou && 'motion-safe:animate-in motion-safe:fade-in motion-safe:duration-200'
                )}
              >
                {!lg && naoUsados.length > 0 && (
                  <div className="shrink-0 border-b px-4 py-2 sm:px-6">
                    <NaoUsados termos={naoUsados} onDispensar={dispensar} />
                  </div>
                )}
                <div className="relative flex min-h-0 flex-1 flex-col overflow-y-auto">
                  <Formulario
                    formulario={formularios[naTela]}
                    localidadeFixaTexto={t('ia.localidadeFixa')}
                    compacto
                    realcar={parado}
                    rotuloEnviar={t('ia.criarTarefa')}
                  />
                </div>
              </div>
            </TabsContent>
          )}
        </div>
      </Tabs>

      <ApelidosSheet aberto={apelidosAbertos} onAberto={setApelidosAbertos} localidade={localidade} />
      <Confirmacao pedido={confirmar} onFechar={() => setConfirmar(null)} onConfirmar={aoConfirmar} />
    </div>
  );
}

function Erro({ erro, locale }) {
  const { t } = useI18n();
  const hora = (ate) =>
    // Arredonda para cima: na hora mostrada, já dá para enviar.
    new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(Math.ceil(ate / 60_000) * 60_000);
  return (
    <Bolha>
      <p>{erro.texto}</p>
      {erro.ate && <p className="font-medium">{t('ia.voltaEm', { hora: hora(erro.ate) })}</p>}
    </Bolha>
  );
}
