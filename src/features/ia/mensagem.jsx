import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Bookmark, Check, CircleCheck, CircleMinus, Plus, Sparkles, TriangleAlert, X } from 'lucide-react';
import { SelosDaInterface } from '@/components/forms/interface-select';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/i18n';
import { infoLegivel } from '@/lib/inventario';
import { splitAlias } from '@/lib/interfaces';
import { cn } from '@/lib/utils';
import { apelidoParaLembrar, liberaTudo, semProtocolo, textoDoQualquer } from './conversa-estado';
import { cabeNoPainel, IDS, TIPOS } from './tipos';

const BOTAO = 'h-auto min-h-11 justify-start whitespace-normal py-2 text-left sm:min-h-9';

/** Bolha com o autor para leitor de tela. */
export function Bolha({ minha = false, children }) {
  const { t } = useI18n();
  return (
    <li
      className={cn(
        'grid w-fit grid-cols-1 max-w-[92%] min-w-0 gap-2 rounded-lg px-3 py-2 text-sm [overflow-wrap:anywhere]',
        minha ? 'ml-auto bg-primary text-primary-foreground' : 'bg-muted text-foreground'
      )}
    >
      <span className="sr-only">{t(minha ? 'ia.voce' : 'ia.isendit')}: </span>
      {children}
    </li>
  );
}

export function Alerta({ children }) {
  return (
    <p className="flex items-start gap-2 rounded-md border border-amber-500/50 bg-amber-500/15 px-2 py-1.5 font-medium text-amber-900 dark:text-amber-200">
      <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{children}</span>
    </p>
  );
}

const ComIcone = ({ icon: Icon, className, children }) => (
  <p className="flex items-start gap-2">
    <Icon className={cn('mt-0.5 size-4 shrink-0', className)} aria-hidden="true" />
    <span className="min-w-0">{children}</span>
  </p>
);

const Opcao = ({ nome, info, selo, onClick }) => (
  <Button type="button" variant="outline" className={cn(BOTAO, 'w-full text-foreground')} onClick={onClick}>
    <span className="grid min-w-0">
      <span className="flex flex-wrap items-center gap-1.5 font-medium [overflow-wrap:anywhere]">
        {nome}
        {selo}
      </span>
      {info && <span className="text-xs font-normal text-muted-foreground [overflow-wrap:anywhere]">{info}</span>}
    </span>
  </Button>
);

const BotaoSolto = ({ variant = 'outline', className, ...props }) => (
  <Button type="button" variant={variant} className={cn(BOTAO, 'w-fit text-foreground', className)} {...props} />
);

/** Um botão por tipo de pedido. `menos`: o que já está na tela. */
export function BotoesDeTipo({ menos, rotulo, disabled, onTipo }) {
  const { t } = useI18n();
  return (
    <div role="group" aria-label={rotulo} className="flex flex-wrap gap-1.5">
      {IDS.filter((id) => id !== menos).map((id) => {
        const { icone: Icone } = TIPOS[id];
        return (
          <BotaoSolto key={id} disabled={disabled} onClick={() => onTipo(id)}>
            <Icone aria-hidden="true" />
            {t(`ia.tipos.${id}.nome`)}
          </BotaoSolto>
        );
      })}
    </div>
  );
}

/** "Não usei no formulário: X": na conversa e, no celular, na aba do formulário. Só avisa, nunca impede o envio. */
export function NaoUsados({ termos, onDispensar }) {
  const { t } = useI18n();
  if (!termos.length) return null;
  return (
    <div className="flex items-start gap-1 rounded-md border border-amber-500/50 bg-amber-500/15 py-1 pr-1 pl-2 text-sm font-medium text-amber-900 dark:text-amber-200">
      <TriangleAlert className="mt-1 size-4 shrink-0" aria-hidden="true" />
      <p className="min-w-0 flex-1 py-0.5 pl-1 [overflow-wrap:anywhere]">
        {t('ia.naoUsados', { termos: termos.join(', ') })}
      </p>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        className="size-11 shrink-0 text-current sm:size-8"
        onClick={() => onDispensar(termos)}
        aria-label={t('ia.dispensar')}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  );
}

/** "Entendi: uma VPN IPsec." com o botão que mostra os outros tipos. */
function Entendi({ texto, ativo, ocupado, onTipo }) {
  const { t } = useI18n();
  const [aberto, setAberto] = useState(false);
  return (
    <div className="grid grid-cols-1 gap-1.5">
      <div className="flex flex-wrap items-center gap-x-2">
        <strong className="font-medium">{texto}</strong>
        {onTipo && !aberto && (
          <Button
            type="button"
            variant="link"
            className="h-11 px-1 text-xs text-muted-foreground underline sm:h-7"
            onClick={() => setAberto(true)}
          >
            {t('ia.naoEIsso')}
          </Button>
        )}
      </div>
      {onTipo && aberto && (
        <>
          <p>{t('ia.qualDestes')}</p>
          <BotoesDeTipo menos={ativo} rotulo={t('ia.qualDestes')} disabled={ocupado} onTipo={onTipo} />
        </>
      )}
    </div>
  );
}

/** Outro tipo de pedido no meio deste: nada muda até a pessoa clicar. */
function Trocar({ bloco, escolha, aberto, ehUltima, ocupado, acoes }) {
  const { t } = useI18n();
  const { para } = bloco;
  if (escolha?.pedido) return <ObjetoPedido escolha={escolha} />;
  if (escolha) {
    return (
      <p>{escolha.trocou ? t('ia.trocar.trocou', { tipo: t(`ia.tipos.${para}.nome`) }) : t('ia.trocar.continuou')}</p>
    );
  }
  if (!ehUltima || !aberto) return <p className="text-xs text-muted-foreground">{t('ia.escolher.superada')}</p>;
  return (
    <div role="group" aria-label={bloco.texto} className="grid grid-cols-1 gap-1.5">
      {cabeNoPainel(para, aberto) && (
        <BotaoSolto disabled={ocupado} onClick={(e) => acoes.pedirNoPainel(bloco, e.currentTarget)}>
          <Plus aria-hidden="true" />
          {t(`ia.tipos.${aberto}.pedirSemSair`)}
        </BotaoSolto>
      )}
      <BotaoSolto disabled={ocupado} onClick={() => acoes.trocar(bloco)}>
        {t(`ia.tipos.${para}.trocar`)}
      </BotaoSolto>
      <BotaoSolto variant="ghost" disabled={ocupado} onClick={() => acoes.continuar(bloco)}>
        {t(`ia.tipos.${aberto}.continuar`)}
      </BotaoSolto>
    </div>
  );
}

function ObjetoPedido({ escolha }) {
  const { t } = useI18n();
  return (
    <ComIcone icon={Check} className="text-primary">
      {escolha.numero
        ? t('ia.objetoPedido', { nome: escolha.nome, numero: escolha.numero })
        : t('ia.objetoPedidoSemNumero', { nome: escolha.nome })}
    </ComIcone>
  );
}

function JaExiste({ bloco, escolha, superada, acoes }) {
  const { t } = useI18n();
  return (
    <>
      <Alerta>{bloco.texto}</Alerta>
      {escolha && <p>{t('ia.jaExiste.criando')}</p>}
      {!escolha && !superada && (
        <div role="group" aria-label={bloco.texto} className="flex flex-wrap gap-1.5">
          <BotaoSolto onClick={() => acoes.usarExistente(bloco)}>{t('ia.jaExiste.usar')}</BotaoSolto>
          <BotaoSolto variant="ghost" onClick={() => acoes.criarOutro(bloco)}>
            {t('ia.jaExiste.criar')}
          </BotaoSolto>
        </div>
      )}
    </>
  );
}

/** "Lembrar que ERP é SRV-TOTVS-01": uma vez por escolha, e só salva com o clique. */
function Lembrar({ apelido, lembrado, onLembrar }) {
  const { t } = useI18n();
  if (lembrado) return <ComIcone icon={Bookmark}>{t('ia.lembrado', apelido)}</ComIcone>;
  return (
    <Button type="button" variant="ghost" className={cn(BOTAO, 'w-fit')} onClick={() => onLembrar(apelido)}>
      <Bookmark aria-hidden="true" />
      {t('ia.lembrar', apelido)}
    </Button>
  );
}

/** `escolher` e `naoEncontrado`: os botões, ou o que foi escolhido. */
function Pergunta({ T, form, bloco, escolha, superada, acao, onde, lembrado, acoes }) {
  const { t } = useI18n();
  const escolher = bloco.tipo === 'escolher';
  const texto = bloco.alerta ? <Alerta>{bloco.texto}</Alerta> : <p>{bloco.texto}</p>;
  const pedir = bloco.novoObjeto && (
    <>
      <Button
        type="button"
        variant={escolher ? 'ghost' : 'outline'}
        className={cn(BOTAO, 'w-fit text-foreground')}
        onClick={(e) => acoes.pedirObjeto(bloco, e.currentTarget)}
      >
        <Plus aria-hidden="true" />
        {t('ia.pedirObjeto')}
      </Button>
      {semProtocolo(bloco.novoObjeto) && <p className="text-xs text-muted-foreground">{t('ia.semProtocolo')}</p>}
    </>
  );
  const irParaCampo = (
    <Button type="button" variant="ghost" className={cn(BOTAO, 'w-fit')} onClick={() => acoes.irParaCampo(bloco.campo)}>
      <ArrowRight aria-hidden="true" />
      {t('ia.irParaCampo')}
    </Button>
  );

  if (escolha?.pedido) {
    return (
      <>
        {texto}
        <ObjetoPedido escolha={escolha} />
      </>
    );
  }
  if (escolha) {
    const apelido = escolha.nome && apelidoParaLembrar(T, form, bloco, escolha.nome);
    return (
      <>
        {texto}
        <ComIcone icon={escolha.nome ? Check : CircleMinus} className={escolha.nome ? 'text-primary' : undefined}>
          {escolha.nome
            ? t('ia.escolher.escolhido', { nome: escolha.rotulo })
            : t('ia.escolher.nenhumaEscolhida', { onde })}
        </ComIcone>
        {escolha.nome && liberaTudo(escolha.nome) && (
          <Alerta>{textoDoQualquer(t, T, bloco.campo, escolha.nome, acao)}</Alerta>
        )}
        {!escolha.nome && irParaCampo}
        {apelido && <Lembrar apelido={apelido} lembrado={lembrado} onLembrar={(a) => acoes.lembrar(bloco, a)} />}
      </>
    );
  }
  if (superada) {
    return (
      <>
        {texto}
        <p className="text-xs text-muted-foreground">{t('ia.escolher.superada')}</p>
      </>
    );
  }
  if (!escolher) {
    return (
      <>
        {texto}
        {pedir || irParaCampo}
      </>
    );
  }
  return (
    <>
      {texto}
      {bloco.opcoes.length > 0 && (
        <div role="group" aria-label={bloco.texto} className="grid grid-cols-1 gap-1.5">
          {bloco.opcoes.map((o) => (
            <Opcao key={o.nome} nome={o.rotulo} info={infoLegivel(o)} onClick={() => acoes.escolher(bloco, o)} />
          ))}
          {!bloco.semNenhuma && (
            <Button
              type="button"
              variant="ghost"
              className={cn(BOTAO, 'w-fit')}
              onClick={() => acoes.escolher(bloco, null)}
            >
              {t('ia.escolher.nenhuma')}
            </Button>
          )}
        </div>
      )}
      {bloco.mais && <p className="text-xs text-muted-foreground">{bloco.mais}</p>}
      {(bloco.mais || !bloco.opcoes.length) && irParaCampo}
      {pedir}
    </>
  );
}

/**
 * Uma resposta do iSendIt. `T` e `form`: o tipo da resposta e o formulário dele (null quando ela não é de nenhum).
 * - contexto: `{ aberto, ehUltima, ocupado, onde, naoUsados }`. `naoUsados`: os termos que ainda faltam.
 * - acoes: `{ escolher(bloco, opcao|null), pedirObjeto, irParaCampo, lembrar, trocar, continuar, pedirNoPainel, escolherTipo,
 *   usarExistente, criarOutro, dispensar }`.
 */
export function Resposta({ T, form, mensagem, blocos, superadas, contexto, acoes, children }) {
  const { t } = useI18n();
  const { resposta, escolhas, lembrados, tirouSegredo } = mensagem;
  const { aberto, ehUltima, ocupado, onde, naoUsados } = contexto;
  const desenhar = (b) => {
    switch (b.tipo) {
      case 'entendi':
        return (
          <Entendi texto={b.texto} ativo={resposta.ativo} ocupado={ocupado} onTipo={ehUltima && acoes.escolherTipo} />
        );
      case 'preenchido':
        return (
          <ComIcone icon={CircleCheck} className="text-primary">
            {b.texto}
          </ComIcone>
        );
      case 'tirado':
        return <ComIcone icon={CircleMinus}>{b.texto}</ComIcone>;
      case 'alerta':
        return <Alerta>{b.texto}</Alerta>;
      case 'naoUsados':
        return <NaoUsados termos={b.termos.filter((x) => naoUsados.includes(x))} onDispensar={acoes.dispensar} />;
      case 'tipos':
        return ehUltima && <BotoesDeTipo rotulo={t('ia.qualDestes')} disabled={ocupado} onTipo={acoes.escolherTipo} />;
      case 'trocar':
        return (
          <div className="grid grid-cols-1 gap-2">
            <p>{b.texto}</p>
            <Trocar
              bloco={b}
              escolha={escolhas[b.chave]}
              aberto={aberto}
              ehUltima={ehUltima}
              ocupado={ocupado}
              acoes={acoes}
            />
          </div>
        );
      case 'jaExiste':
        return (
          <div className="grid grid-cols-1 gap-2">
            <JaExiste bloco={b} escolha={escolhas[b.chave]} superada={superadas.has(b.chave)} acoes={acoes} />
          </div>
        );
      case 'escolher':
      case 'naoEncontrado':
        return (
          <div className="grid grid-cols-1 gap-2">
            <Pergunta
              T={T}
              form={form}
              bloco={b}
              escolha={escolhas[b.chave]}
              superada={superadas.has(b.chave)}
              acao={resposta.acao}
              onde={onde}
              lembrado={lembrados.includes(b.chave)}
              acoes={acoes}
            />
          </div>
        );
      default:
        // `pergunta` é o único texto livre da IA: sempre texto puro.
        return <p className="whitespace-pre-wrap">{b.texto}</p>;
    }
  };
  return (
    <Bolha>
      {tirouSegredo && <Alerta>{t('ia.segredo')}</Alerta>}
      {blocos.map((b, i) => (
        <Fragment key={b.chave ?? i}>{desenhar(b)}</Fragment>
      ))}
      {children}
    </Bolha>
  );
}

/** A mensagem que abre a conversa nova: a tarefa criada, com o link do chamado. */
export function Criado({ criado }) {
  const { t } = useI18n();
  const { id, numero, varios } = criado;
  return (
    <Bolha>
      <ComIcone icon={CircleCheck} className="text-primary">
        {numero ? (
          <>
            {t('ia.criado.texto')}{' '}
            <Link to={`/tarefas?chamado=${id}`} className="font-medium text-primary underline underline-offset-4">
              #{numero}
            </Link>
          </>
        ) : (
          t('ia.criado.semNumero')
        )}
      </ComIcone>
      <p>{t(varios ? 'ia.criado.proximo' : 'ia.criado.outro')}</p>
    </Bolha>
  );
}

/** As interfaces já escolhidas pelos botões do próximo passo: `[campo, nome]`. */
export function PassosFeitos({ T, feitos }) {
  const { t } = useI18n();
  return feitos.map(([campo, nome]) => (
    <ComIcone key={campo} icon={Check} className="text-primary">
      {t(`ia.tipos.${T.id}.campos.${campo}`)}: {splitAlias(nome).nome}
    </ComIcone>
  ));
}

/** O próximo passo (`proximoPasso`): acompanha o formulário e só aparece na última mensagem. `extra`: dito junto do "pronta". */
export function Passo({ T, passo, aviso, extra, onde, comVer, onInterface, onIr }) {
  const { t } = useI18n();
  if (!passo) return null;
  if (passo.tipo === 'pronta') {
    return (
      <>
        {aviso && <Alerta>{aviso}</Alerta>}
        <ComIcone icon={Sparkles} className="text-primary">
          <strong className="font-medium">{t(`ia.tipos.${T.id}.pronta`, { onde })}</strong>
        </ComIcone>
        {extra && <p>{extra}</p>}
        {comVer && (
          <Button type="button" variant="outline" className={cn(BOTAO, 'w-fit text-foreground')} onClick={() => onIr()}>
            {t(`ia.tipos.${T.id}.ver`)}
          </Button>
        )}
      </>
    );
  }
  const texto =
    passo.tipo === 'interface'
      ? t(passo.opcoes.length ? 'ia.falta.interface' : 'ia.falta.interfaceMuitas', {
          campo: passo.texto,
          onde,
        })
      : t('ia.falta.campo', { falta: passo.texto, onde });
  return (
    <div className="grid grid-cols-1 gap-2">
      <p>{texto}</p>
      {aviso && <Alerta>{aviso}</Alerta>}
      {passo.opcoes?.length ? (
        <div role="group" aria-label={texto} className="grid grid-cols-1 gap-1.5">
          {passo.opcoes.map(({ valor, nome, info, interface: i }) => (
            <Opcao
              key={valor}
              nome={nome}
              info={info}
              selo={i && <SelosDaInterface tipo={i.tipo} membros={i.membros} pendente={i.pendente} />}
              onClick={() => onInterface(passo.campo, valor)}
            />
          ))}
        </div>
      ) : (
        <Button type="button" variant="ghost" className={cn(BOTAO, 'w-fit')} onClick={() => onIr(passo.id)}>
          <ArrowRight aria-hidden="true" />
          {t('ia.irParaCampo')}
        </Button>
      )}
    </div>
  );
}
