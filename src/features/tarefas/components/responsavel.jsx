import { useId } from 'react';
import { Loader2, UserCheck } from 'lucide-react';
import { Combobox } from '@/components/forms/combobox';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { iniciais } from '@/features/usuarios/regras';
import { useI18n } from '@/i18n';
import { cn } from '@/lib/utils';
import { useDefinirResponsavel } from '../mutations';
import { useResponsaveis } from '../queries';

/*
 * Responsável pelo chamado (migration 015): avatar com iniciais, o nome na lista, o filtro Todos/Meus/Sem responsável e
 * o campo do detalhe (Combobox com as pessoas do próprio lado, "Sem responsável" e o atalho Assumir).
 */

/** Valor do Combobox para "Sem responsável" (os outros são ids de usuário). */
const SEM = 'sem-responsavel';

/** "Você", o nome ou "Usuário sem nome" (nunca o e-mail). */
function nomeDoResponsavel(t, responsavel) {
  if (!responsavel) return t('tarefas.responsavel.sem');
  if (responsavel.voce) return t('tarefas.responsavel.voce');
  return responsavel.nome || t('tarefas.responsavel.semNome');
}

function Avatar({ nome, className }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[0.625rem] font-semibold text-primary',
        className
      )}
    >
      {nome ? iniciais(nome) : '?'}
    </span>
  );
}

/** Avatar + nome do responsável (ou "Sem responsável" em cinza). `empresa`: o nome da empresa quando é do outro lado. */
export function ResponsavelNome({ responsavel, empresa, className }) {
  const { t } = useI18n();
  if (!responsavel) {
    return <span className={cn('text-muted-foreground', className)}>{t('tarefas.responsavel.sem')}</span>;
  }
  const nome = nomeDoResponsavel(t, responsavel);
  return (
    <span className={cn('flex min-w-0 items-center gap-2', className)}>
      <Avatar nome={responsavel.nome} />
      <span className="truncate">
        {nome}
        {empresa && <span className="text-muted-foreground"> · {empresa}</span>}
      </span>
    </span>
  );
}

/** Filtro Todos / Meus / Sem responsável (com as contagens da primeira página). */
export function ResponsavelFilter({ value, onChange, counts, total }) {
  const { t } = useI18n();
  const opcoes = [
    { value: null, label: t('tarefas.responsavel.filtro.todos'), count: total },
    { value: 'meus', label: t('tarefas.responsavel.filtro.meus'), count: counts.meus },
    { value: 'sem', label: t('tarefas.responsavel.filtro.sem'), count: counts.semResponsavel },
  ];
  return (
    <div
      role="group"
      aria-label={t('tarefas.responsavel.filtro.rotulo')}
      className="inline-flex w-full rounded-lg border bg-muted/40 p-1 sm:w-auto"
    >
      {opcoes.map((o) => {
        const ativo = (value ?? null) === o.value;
        return (
          <button
            key={o.value ?? 'todos'}
            type="button"
            aria-pressed={ativo}
            onClick={() => onChange(o.value)}
            className={cn(
              'inline-flex h-8 flex-1 cursor-pointer items-center justify-center gap-1.5 rounded-md px-3 text-sm font-medium whitespace-nowrap transition-colors outline-none sm:flex-none',
              'focus-visible:ring-[3px] focus-visible:ring-ring/50',
              ativo ? 'bg-background text-foreground shadow-sm' : 'text-muted-foreground hover:text-foreground'
            )}
          >
            {o.label}
            {typeof o.count === 'number' && (
              <span className="min-w-5 rounded-full bg-muted px-1.5 text-center text-xs text-muted-foreground tabular-nums">
                {o.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}

/**
 * Campo Responsável do detalhe. `podeDefinir` (Administradora e Admin do cliente): Combobox com as pessoas do próprio
 * lado (`tasks/responsaveis`), "Sem responsável" e o atalho Assumir. Sem permissão (Analista do cliente): só leitura.
 * `meuLado`: 'administradora' | 'cliente' (do papel da sessão). `empresaOutroLado`: o nome da empresa do outro lado
 * ("João · Cliente X" quando o responsável é de lá; escolher alguém do meu lado troca, e o evento registra).
 */
export function ResponsavelCampo({ taskId, responsavel, podeDefinir, meuLado, empresaOutroLado }) {
  const { t } = useI18n();
  const id = useId();
  const pessoas = useResponsaveis({ enabled: podeDefinir });
  const definir = useDefinirResponsavel();
  const salvando = definir.isPending && definir.variables?.taskId === taskId;
  const doOutroLado = Boolean(responsavel) && responsavel.lado !== meuLado;
  const empresa = doOutroLado ? empresaOutroLado : null;

  if (!podeDefinir) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-sm font-medium">{t('tarefas.responsavel.titulo')}</span>
        <ResponsavelNome responsavel={responsavel} empresa={empresa} className="text-sm" />
      </div>
    );
  }

  const lista = pessoas.data ?? [];
  const eu = lista.find((p) => p.voce);
  const semNome = t('tarefas.responsavel.semNome');
  const opcoes = [
    { value: SEM, label: t('tarefas.responsavel.sem') },
    ...lista.map((p) => ({
      value: p.id,
      label: p.voce ? `${p.nome || semNome} (${t('tarefas.responsavel.voce')})` : p.nome || semNome,
      description: t(`configuracoes.usuarios.perfis.${p.perfil === 'admin' ? 'admin' : 'analista'}`),
    })),
  ];
  // Do outro lado (ou alguém que não está mais na minha lista): o Combobox mostra o nome como placeholder.
  const naLista = responsavel && lista.some((p) => p.id === responsavel.id);
  const atual = !responsavel ? SEM : naLista ? responsavel.id : undefined;
  const rotuloAtual = responsavel
    ? `${responsavel.nome || semNome}${empresa ? ` · ${empresa}` : ''}`
    : t('tarefas.responsavel.sem');

  const escolher = (valor) => {
    const p = valor === SEM ? null : lista.find((x) => x.id === valor);
    if (valor !== SEM && !p) return;
    if ((p?.id ?? null) === (responsavel?.id ?? null)) return;
    const novo = p ? { id: p.id, nome: p.nome ?? null, lado: meuLado, voce: p.voce } : null;
    definir.mutate({ taskId, responsavel: novo, anterior: responsavel ?? null });
  };

  return (
    <div className="grid gap-2">
      <div className="flex flex-wrap items-center gap-3">
        <Label htmlFor={`${id}-responsavel`} className="text-sm">
          {t('tarefas.responsavel.titulo')}
        </Label>
        <Combobox
          id={`${id}-responsavel`}
          value={atual}
          onChange={escolher}
          options={opcoes}
          placeholder={rotuloAtual}
          searchPlaceholder={t('tarefas.responsavel.buscar')}
          emptyText={t('tarefas.responsavel.nenhum')}
          loading={pessoas.isLoading}
          disabled={salvando}
          aria-describedby={doOutroLado ? `${id}-outro` : undefined}
          className={cn('h-11 w-auto max-w-full min-w-48 flex-1 sm:h-10 sm:max-w-xs', responsavel && 'text-foreground')}
        />
        {eu && responsavel?.id !== eu.id && (
          <Button
            type="button"
            variant="outline"
            className="h-11 shrink-0 sm:h-10"
            onClick={() => escolher(eu.id)}
            disabled={salvando}
            title={t('tarefas.responsavel.assumirAjuda')}
          >
            {salvando ? <Loader2 className="animate-spin" aria-hidden="true" /> : <UserCheck aria-hidden="true" />}
            {t('tarefas.responsavel.assumir')}
          </Button>
        )}
      </div>
      {doOutroLado && (
        <p id={`${id}-outro`} className="text-xs text-muted-foreground">
          {t('tarefas.responsavel.outroLado', { nome: rotuloAtual })}
        </p>
      )}
      {pessoas.isError && (
        <p role="alert" className="text-xs text-destructive">
          {t('tarefas.responsavel.erroLista')}
        </p>
      )}
    </div>
  );
}
