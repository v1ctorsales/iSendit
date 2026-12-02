import { useMemo, useReducer, useState } from 'react';
import { Boxes, FileText, Globe, MapPin, Network } from 'lucide-react';
import { toast } from 'sonner';
import { PageContainer, PageHeader } from '@/components/layout/page-header';
import { ChipsInput } from '@/components/forms/chips-input';
import { mergeTokens } from '@/components/forms/chips';
import { FormField, FormSection, InlineError } from '@/components/forms/form-layout';
import { fieldIds, focusField } from '@/components/forms/field-utils';
import { LocalidadeSelect } from '@/components/forms/localidade-select';
import { SubmitBar } from '@/components/forms/submit-bar';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { useLocalidades, useObjetos, usePrefetchLocalidade } from '@/features/rede/hooks';
import { useCriarObjeto } from '@/features/tarefas/mutations';
import { isFqdn, parseCidr, prefixToMask } from '@/lib/net';

const FORM_ID = 'form-objeto';
const MASCARA_PADRAO = '/32';

/** Valor gravado em `formType` → rótulo. */
const TIPOS = [
  { value: 'ip', label: 'IP / Subnet', icon: Network },
  { value: 'fqdn', label: 'FQDN', icon: Globe },
  { value: 'addressGroup', label: 'Grupo', icon: Boxes },
];
const TIPO_LABEL = { ip: 'IP', fqdn: 'FQDN', addressGroup: 'Address Group' };

// /32 → /1, como o seletor antigo (/0 pode ser digitado como 0.0.0.0/0).
const MASCARAS = Array.from({ length: 32 }, (_, i) => 32 - i).map((n) => ({
  value: `/${n}`,
  label: `/${n}`,
  mask: prefixToMask(n),
}));

const INITIAL = {
  tipo: 'ip',
  localidade: '',
  nomeObj: '',
  ip: '',
  masc: MASCARA_PADRAO,
  fqdn: '',
  membros: [],
  membrosText: '',
  desc: '',
  obs: '',
};

function reducer(state, event) {
  switch (event.type) {
    case 'set':
      // Trocar de tipo mantém todos os campos (inclusive localidade, nome, descrição e observação).
      return { ...state, [event.field]: event.value };
    case 'localidade':
      if (event.value === state.localidade) return state;
      // Os membros do grupo são objetos da localidade: trocar a localidade limpa a seleção.
      return { ...state, localidade: event.value, membros: [], membrosText: '' };
    case 'reset':
      // Reset completo após o envio (inclui os membros: corrige B17). Mantém tipo e localidade.
      return { ...INITIAL, tipo: state.tipo, localidade: state.localidade };
    default:
      return state;
  }
}

/** IP e máscara no formato que o backend espera: ip "10.0.0.0", masc "/24". */
function ipEMascara(form) {
  const parsed = parseCidr(form.ip);
  if (!parsed) return null;
  return { ip: parsed.ip, masc: parsed.prefix != null ? `/${parsed.prefix}` : form.masc, cidr: parsed.prefix != null };
}

export function EnviarObjetoPage() {
  const [form, dispatch] = useReducer(reducer, INITIAL);
  const { mutateAsync: criarObjeto, isPending: submitting } = useCriarObjeto();
  // Só o grupo usa a lista de objetos (membros); IP e FQDN não buscam nada da localidade.
  const prefetchLocalidade = usePrefetchLocalidade({ interfaces: false });
  const [showErrors, setShowErrors] = useState(false);
  const [touched, setTouched] = useState({});
  const set = (field) => (value) => dispatch({ type: 'set', field, value });
  const touch = (field) => () => setTouched((t) => (t[field] ? t : { ...t, [field]: true }));

  const localidades = useLocalidades();
  const objetos = useObjetos(form.tipo === 'addressGroup' ? form.localidade : '');

  const membrosValidos = useMemo(() => new Set(objetos.data.map((o) => o.nome)), [objetos.data]);
  const membrosFinal = useMemo(
    () => mergeTokens(form.membros, form.membrosText, { allowed: membrosValidos }).value,
    [form.membros, form.membrosText, membrosValidos]
  );

  const endereco = ipEMascara(form);

  // Erros por campo: { id: [texto do "Falta:", mensagem no campo, mostrar já?] }.
  const problems = [];
  if (!form.localidade) problems.push(['obj-localidade', 'localidade', 'Escolha a localidade.']);
  if (!form.nomeObj.trim()) problems.push(['obj-nome', 'nome', 'Informe o nome do objeto.']);
  if (form.tipo === 'ip') {
    if (!form.ip.trim()) problems.push(['obj-ip', 'IP', 'Informe o IP ou a subnet.']);
    else if (!endereco)
      problems.push([
        'obj-ip',
        'IP válido',
        'IP inválido. Use 10.0.0.1 ou 10.0.0.0/24 (octetos de 0 a 255, máscara de /0 a /32).',
        true,
      ]);
  }
  if (form.tipo === 'fqdn') {
    if (!form.fqdn.trim()) problems.push(['obj-fqdn', 'FQDN', 'Informe o FQDN.']);
    else if (!isFqdn(form.fqdn))
      problems.push([
        'obj-fqdn',
        'FQDN válido',
        'FQDN inválido. Ex.: www.exemplo.com.br ou *.exemplo.com (rótulos de até 63 caracteres, total até 253).',
        true,
      ]);
  }
  if (form.tipo === 'addressGroup' && !membrosFinal.length)
    problems.push(['obj-membros', 'membros', 'Escolha ao menos um objeto da localidade.']);

  const errorFor = (id) => {
    const p = problems.find(([pid]) => pid === id);
    if (!p) return undefined;
    const [, , message, formato] = p;
    return showErrors || (formato && touched[id]) ? message : undefined;
  };
  const described = (id, help) => fieldIds(id, { help, error: errorFor(id) });

  const summary = (() => {
    const nome = form.nomeObj.trim() || 'sem nome';
    if (form.tipo === 'ip') return `${TIPO_LABEL.ip} · ${nome} · ${endereco ? `${endereco.ip}${endereco.masc}` : '?'}`;
    if (form.tipo === 'fqdn') return `${TIPO_LABEL.fqdn} · ${nome} · ${form.fqdn.trim() || '?'}`;
    return `${TIPO_LABEL.addressGroup} · ${nome} · ${membrosFinal.length} ${membrosFinal.length === 1 ? 'membro' : 'membros'}`;
  })();

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (submitting) return;
    if (problems.length) {
      setShowErrors(true);
      focusField(problems[0][0]);
      return;
    }

    // Mesmas chaves e formatos do Form antigo (membros "a, b"). A máscara só vai para IP;
    // a empresa e a Pai vêm do token no servidor.
    const tipo = form.tipo;
    const payload = {
      formType: tipo,
      nomeObj: form.nomeObj,
      ip: tipo === 'ip' ? endereco.ip : '',
      masc: tipo === 'ip' ? endereco.masc : '',
      desc: form.desc,
      obs: form.obs,
      fqdn: tipo === 'fqdn' ? form.fqdn.trim() : '',
      membros: tipo === 'addressGroup' ? membrosFinal.join(', ') : '',
      localidade: form.localidade,
    };

    try {
      await criarObjeto(payload);
      toast.success('Objeto enviado!', { description: `${TIPO_LABEL[tipo]} ${form.nomeObj}` });
      dispatch({ type: 'reset' });
      setShowErrors(false);
      setTouched({});
    } catch (err) {
      toast.error(err.message || 'Erro ao enviar o objeto.');
    }
  };

  return (
    <form id={FORM_ID} onSubmit={handleSubmit} noValidate className="flex flex-1 flex-col">
      <PageContainer size="md">
        <PageHeader
          title="Enviar objeto"
          description="Crie um endereço (IP ou FQDN) ou um grupo de endereços no firewall da empresa Pai."
        />

        <div className="grid gap-4">
          <FormSection icon={MapPin} title="Tipo e localidade">
            <div className="grid gap-2">
              <Label id="obj-tipo-label">Tipo</Label>
              <ToggleGroup
                type="single"
                variant="outline"
                aria-labelledby="obj-tipo-label"
                value={form.tipo}
                onValueChange={(value) => value && set('tipo')(value)}
                className="grid w-full grid-cols-3"
              >
                {TIPOS.map(({ value, label, icon: Icon }) => (
                  <ToggleGroupItem
                    key={value}
                    value={value}
                    className="h-10 w-full gap-2 px-2 data-[state=on]:border-primary/40 data-[state=on]:bg-primary/10 data-[state=on]:text-primary"
                  >
                    <Icon aria-hidden="true" />
                    <span className="truncate">{label}</span>
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>

            {localidades.error ? (
              <InlineError message={localidades.error} onRetry={localidades.reload} />
            ) : (
              <FormField
                id="obj-localidade"
                label="Localidade"
                required
                error={errorFor('obj-localidade')}
                help={
                  !localidades.loading && !localidades.data.length
                    ? 'Nenhuma localidade cadastrada pela empresa Pai.'
                    : undefined
                }
              >
                <LocalidadeSelect
                  id="obj-localidade"
                  localidades={localidades.data}
                  loading={localidades.loading}
                  value={form.localidade}
                  onChange={(value) => dispatch({ type: 'localidade', value })}
                  onHighlight={form.tipo === 'addressGroup' ? prefetchLocalidade : undefined}
                  invalid={Boolean(errorFor('obj-localidade'))}
                  aria-describedby={described('obj-localidade')}
                />
              </FormField>
            )}
          </FormSection>

          <FormSection icon={TIPOS.find((t) => t.value === form.tipo).icon} title={TIPO_LABEL[form.tipo]}>
            <FormField id="obj-nome" label="Nome do objeto" required error={errorFor('obj-nome')}>
              <Input
                id="obj-nome"
                value={form.nomeObj}
                maxLength={79}
                onChange={(e) => set('nomeObj')(e.target.value)}
                placeholder={form.tipo === 'addressGroup' ? 'Ex.: GRP-SERVIDORES' : 'Ex.: SRV-WEB-01'}
                autoComplete="off"
                className="h-10"
                aria-invalid={Boolean(errorFor('obj-nome')) || undefined}
                aria-describedby={described('obj-nome')}
              />
            </FormField>

            {form.tipo === 'ip' && (
              <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
                <FormField
                  id="obj-ip"
                  label="IP ou subnet"
                  required
                  help="10.0.0.1 ou 10.0.0.0/24. Sem /, use a máscara ao lado."
                  error={errorFor('obj-ip')}
                >
                  <Input
                    id="obj-ip"
                    value={form.ip}
                    onChange={(e) => set('ip')(e.target.value)}
                    onBlur={touch('obj-ip')}
                    placeholder="10.0.0.0/24"
                    inputMode="decimal"
                    autoComplete="off"
                    spellCheck={false}
                    className="h-10 font-mono"
                    aria-invalid={Boolean(errorFor('obj-ip')) || undefined}
                    aria-describedby={described('obj-ip', true)}
                  />
                </FormField>
                {endereco?.cidr ? (
                  <div className="grid content-start gap-2">
                    <span className="text-sm font-medium">Máscara</span>
                    <p className="flex h-10 items-center rounded-md border border-dashed px-3 font-mono text-sm text-muted-foreground">
                      {endereco.masc}
                    </p>
                    <p className="text-xs text-muted-foreground">{prefixToMask(endereco.masc.slice(1))}</p>
                  </div>
                ) : (
                  <FormField id="obj-mascara" label="Máscara" help={prefixToMask(form.masc.slice(1))}>
                    <Select value={form.masc} onValueChange={set('masc')}>
                      <SelectTrigger
                        id="obj-mascara"
                        className="h-10 w-full font-mono"
                        aria-describedby={described('obj-mascara', true)}
                      >
                        {/* Só o prefixo no gatilho; a máscara decimal fica na ajuda e na lista. */}
                        <SelectValue>{form.masc}</SelectValue>
                      </SelectTrigger>
                      <SelectContent position="popper" className="max-h-72">
                        {MASCARAS.map((m) => (
                          <SelectItem key={m.value} value={m.value} className="font-mono">
                            {m.label}
                            <span className="text-xs text-muted-foreground">{m.mask}</span>
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </FormField>
                )}
              </div>
            )}

            {form.tipo === 'fqdn' && (
              <FormField
                id="obj-fqdn"
                label="FQDN"
                required
                help="Ex.: www.exemplo.com.br. Curinga só no início: *.exemplo.com."
                error={errorFor('obj-fqdn')}
              >
                <Input
                  id="obj-fqdn"
                  value={form.fqdn}
                  onChange={(e) => set('fqdn')(e.target.value)}
                  onBlur={touch('obj-fqdn')}
                  placeholder="www.exemplo.com.br"
                  inputMode="url"
                  autoComplete="off"
                  spellCheck={false}
                  className="h-10 font-mono"
                  aria-invalid={Boolean(errorFor('obj-fqdn')) || undefined}
                  aria-describedby={described('obj-fqdn', true)}
                />
              </FormField>
            )}

            {form.tipo === 'addressGroup' && (
              <>
                {form.localidade && objetos.error ? (
                  <InlineError message={objetos.error} onRetry={objetos.reload} />
                ) : (
                  <FormField
                    id="obj-membros"
                    label="Membros"
                    required
                    labelFor={false}
                    help={
                      form.localidade
                        ? 'Só objetos que já existem nesta localidade.'
                        : 'Escolha a localidade para ver os objetos.'
                    }
                    error={errorFor('obj-membros')}
                  >
                    <ChipsInput
                      id="obj-membros"
                      label="Membros do grupo"
                      value={form.membros}
                      onChange={set('membros')}
                      inputValue={form.membrosText}
                      onInputValueChange={set('membrosText')}
                      suggestions={objetos.data}
                      allowFreeText={false}
                      loading={Boolean(form.localidade) && objetos.loading}
                      disabled={!form.localidade}
                      placeholder="Buscar objetos da localidade"
                      emptyText="Nenhum objeto encontrado nesta localidade."
                      invalid={Boolean(errorFor('obj-membros'))}
                      aria-describedby={described('obj-membros', true)}
                    />
                  </FormField>
                )}
              </>
            )}
          </FormSection>

          <FormSection icon={FileText} title="Identificação">
            <FormField id="obj-desc" label="Descrição" help="Vai para o firewall como comentário (set comment).">
              <Input
                id="obj-desc"
                value={form.desc}
                onChange={(e) => set('desc')(e.target.value)}
                placeholder="Um comentário que irá para o firewall"
                autoComplete="off"
                className="h-10"
                aria-describedby={described('obj-desc', true)}
              />
            </FormField>
            <FormField
              id="obj-obs"
              label="Observação"
              help="Mensagem para quem vai criar o objeto. Não vai para o script."
            >
              <Textarea
                id="obj-obs"
                value={form.obs}
                onChange={(e) => set('obs')(e.target.value)}
                rows={3}
                aria-describedby={described('obj-obs', true)}
              />
            </FormField>
          </FormSection>
        </div>
      </PageContainer>

      <SubmitBar
        summary={summary}
        missing={problems.map(([, text]) => text)}
        submitting={submitting}
        width="max-w-3xl"
      />
    </form>
  );
}
