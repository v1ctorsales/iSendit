/*
 * Mensagens do servidor em pt-BR e inglês (docs/i18n.md, "Mensagens do servidor").
 *
 * - O idioma da requisição vem do header `X-Idioma` (`pt-BR` | `en`; qualquer outro valor = pt-BR).
 * - `HttpError(status, 'chave.da.mensagem', code, vars)`: o texto sai do dicionário no idioma da requisição.
 *   Um texto que não é chave (ex.: testes) passa como está.
 * - Schemas zod são montados uma vez, no carregamento do módulo, então as mensagens deles são marcadores
 *   (`m('validacao.informe', { rotulo: 'porta' })`) que o `defineEndpoint` traduz no idioma da requisição.
 * - `{rotulo}` é a chave de um rótulo (`rotulos.*`, com artigo em pt-BR: "a porta"); `{Rotulo}` é o mesmo
 *   com a primeira letra maiúscula.
 * - O `code` de cada erro nunca muda com o idioma: o front decide por ele, não pelo texto.
 */

export const IDIOMAS = ['pt-BR', 'en'];
export const IDIOMA_PADRAO = 'pt-BR';

/** Valor do header `X-Idioma` (ou de `empresas.idioma`) → idioma suportado; qualquer outra coisa = pt-BR. */
export function idiomaValido(valor) {
  const v = Array.isArray(valor) ? valor[0] : valor;
  return IDIOMAS.includes(v) ? v : IDIOMA_PADRAO;
}

export const idiomaDaRequisicao = (req) => idiomaValido(req?.headers?.['x-idioma']);

const MENSAGENS = {
  'pt-BR': {
    http: {
      jsonInvalido: 'O corpo da requisição não é um JSON válido.',
      jsonObjeto: 'O corpo da requisição deve ser um objeto JSON.',
      configuracao: 'Servidor sem configuração. Avise o administrador.',
      metodo: 'Método não permitido',
      contentType: 'Envie o corpo como application/json.',
      acaoDesconhecida: 'Ação desconhecida',
      semToken: 'Faça login para continuar.',
      sessaoInvalida: 'Sua sessão expirou. Entre novamente.',
      papel: 'Você não tem permissão para esta ação.',
      perfil: 'Seu perfil não permite esta ação.',
      dadosInvalidos: 'Dados inválidos.',
      interno: 'Erro interno',
    },
    empresa: {
      semPai: 'Sua empresa não está vinculada a uma administradora.',
      naoEncontrada: 'Empresa não encontrada.',
      dadosMudaram: 'Os dados da sua empresa mudaram. Entre novamente.',
      paiNaoEncontrada: 'A administradora vinculada não foi encontrada.',
    },
    rotulos: {
      link: 'o link',
      email: 'o e-mail',
      nomeRegra: 'o nome da regra',
      porta: 'a porta',
      interfaceOrigem: 'a interface de origem',
      interfaceDestino: 'a interface de destino',
      objetoOrigem: 'o objeto de origem',
      objetoDestino: 'o objeto de destino',
      usuarios: 'os usuários',
      grupos: 'os grupos',
      descricao: 'a descrição',
      observacao: 'a observação',
      localidade: 'a localidade',
      nomeObjeto: 'o nome do objeto',
      ip: 'o IP',
      mascara: 'a máscara',
      fqdn: 'o FQDN',
      membros: 'os membros',
      nomeLocalidade: 'o nome da localidade',
      novoNome: 'o novo nome',
      nomeInterface: 'o nome da interface',
      nomeCliente: 'o nome do cliente',
      nomePessoa: 'o nome',
      nomeResponsavel: 'o nome do responsável',
      nomeEmpresa: 'o nome da empresa',
      mensagem: 'a mensagem',
      comentario: 'o comentário',
    },
    validacao: {
      informe: 'Informe {rotulo}.',
      max: '{Rotulo} deve ter no máximo {max} caracteres.',
      deveSerTexto: '{Rotulo} deve ser um texto.',
      umaLinha: '{Rotulo} não pode ter quebra de linha nem caracteres de controle.',
      tarefaInvalida: 'Tarefa inválida.',
      statusInvalido: 'Status inválido.',
      buscaTexto: 'A busca deve ser um texto.',
      buscaMax: 'A busca deve ter no máximo {max} caracteres.',
      buscaLinha: 'A busca não pode ter quebra de linha.',
      responsavelFiltro: 'Filtro de responsável inválido.',
      responsavelId: 'Responsável inválido.',
      cursorInvalido: 'Cursor de paginação inválido.',
      limiteInvalido: 'Limite inválido.',
      limiteMax: 'O limite máximo é {max}.',
      acao: 'A ação deve ser accept ou deny.',
      nat: 'O NAT deve ser enable ou disable.',
      tipoObjeto: 'Tipo de objeto inválido.',
      ip: 'Informe um IP válido.',
      mascara: 'Informe a máscara no formato /0 a /32.',
      fqdn: 'Informe o FQDN.',
      membros: 'Escolha ao menos um membro.',
      idioma: 'Idioma inválido. Use pt-BR, en ou null (automático).',
      senhaObrigatoria: 'A senha é obrigatória.',
      novaSenha: 'Informe a nova senha.',
      senhaMin: 'A senha deve ter pelo menos {min} caracteres.',
      senhaMax: 'A senha deve ter no máximo {max} caracteres.',
      arquivoConteudo: 'Envie o conteúdo do arquivo.',
      arquivoVazio: 'O arquivo está vazio.',
      filhaObrigatoria: 'Escolha o cliente da localidade.',
      emailInvalido: 'Informe um e-mail válido.',
      clienteInvalido: 'Cliente inválido.',
      excluirLocalidades: 'Informe se as localidades do cliente devem ser excluídas.',
      controle: '{Rotulo} não pode ter caracteres de controle.',
      comentarioObrigatorio:
        'Escreva um comentário para mudar para "Aguardando cliente": diga ao cliente o que ele precisa validar ou fazer.',
      preferenciaVazia: 'Informe ao menos uma preferência para salvar.',
      emailMensagens: 'O aviso por e-mail deve ser verdadeiro ou falso.',
      eventoInvalido: 'Evento inválido.',
      perfil: 'Perfil inválido. Use admin ou analista.',
      usuarioInvalido: 'Usuário inválido.',
      alteracaoVazia: 'Informe o que deve mudar.',
      nomeEmpresaMin: 'O nome da empresa deve ter pelo menos {min} caracteres.',
    },
    conta: {
      loginInvalido: 'Usuário ou senha incorretos',
      esqueci: 'Se esse email estiver cadastrado, as instruções de recuperação foram enviadas com sucesso!',
      linkInvalido: 'Link inválido ou expirado. Peça um novo em "Esqueci minha senha".',
      senhaRedefinida: 'Senha redefinida com sucesso!',
      preferenciasSalvas: 'Preferências salvas.',
      inativa: {
        teste_encerrado: 'Seu período de teste terminou. Fale com a gente para continuar usando o iSendIt.',
        expirada: 'O acesso desta conta expirou. Fale com a gente para continuar usando o iSendIt.',
        administradora_inativa:
          'O acesso de {administradora} ao iSendIt está suspenso. Fale com a sua administradora para continuar.',
      },
      limiteCadastros: 'Muitos cadastros agora. Tente de novo em alguns minutos.',
      signupEnviado: 'Enviamos um link para {email}. Confira a caixa de entrada e o spam.',
    },
    tarefas: {
      naoEncontrada: 'Tarefa não encontrada',
      statusNaoPermitido: 'Este status só pode ser definido pela administradora.',
      semResponsavel: 'Defina um responsável antes de mudar o status do chamado.',
      responsavelInvalido: 'Esta pessoa não pode ser responsável por este chamado.',
      responsavelAlterado: 'Responsável alterado.',
      regraEnviada: 'Regra de firewall enviada.',
      objetoEnviado: 'Objeto enviado.',
      objetoDuplicado: 'Já existe um objeto com esse nome nesta localidade',
      atualizada: 'Tarefa atualizada com sucesso',
      apagada: 'Tarefa deletada com sucesso',
      mensagemEnviada: 'Mensagem enviada.',
      limiteMensagens: 'Limite de {max} mensagens por minuto atingido. Aguarde um pouco e tente de novo.',
    },
    rede: {
      localidadeNaoEncontrada: 'Localidade não encontrada.',
      localidadeDuplicada: 'Já existe uma localidade com esse nome',
      localidadeCriada: 'Localidade criada com sucesso',
      localidadeAtualizada: 'Localidade atualizada com sucesso',
      localidadeExcluida: 'Localidade, interfaces e objetos excluídos com sucesso',
      arquivoGrande: 'O arquivo passa de 4 MB. Exporte só as seções necessárias.',
      nadaParaImportar: 'Nenhum dado encontrado para importar.',
      importado: 'Interfaces e objetos importados com sucesso.',
      interfaceDuplicada: 'Já existe uma interface com esse nome nessa localidade',
      interfaceCriada: 'Interface criada com sucesso',
      interfaceAtualizada: 'Interface atualizada com sucesso',
      interfaceNaoEncontrada: 'Interface não encontrada.',
      interfaceExcluida: 'Interface excluída com sucesso',
      filhaInvalida: 'O cliente escolhido não é um cliente da sua empresa.',
    },
    clientes: {
      naoEncontrado: 'Cliente não encontrado.',
      emailEmUso: 'Já existe uma conta com este e-mail.',
      emailBloqueado: 'O e-mail é o login do cliente e não pode ser trocado depois que a conta é criada.',
      jaAtivo: 'Este cliente já criou a senha: não há convite para reenviar.',
      aguardeReenvio: 'Aguarde {segundos} s para enviar outro convite a este cliente.',
      limiteConvites: 'Limite de {max} convites por hora atingido. Tente de novo mais tarde.',
      criado: 'Cliente cadastrado. Convite enviado para {email}.',
      criadoSemConvite: 'Cliente cadastrado, mas o convite não foi enviado.',
      atualizado: 'Cliente atualizado.',
      atualizadoConvite: 'Cliente atualizado. Novo convite enviado para {email}.',
      atualizadoSemConvite: 'Cliente atualizado, mas o novo convite não foi enviado.',
      conviteReenviado: 'Convite reenviado para {email}.',
      conviteFalhou: 'Não foi possível enviar o convite. Tente de novo em instantes.',
      excluido: 'Cliente "{nome}" excluído.',
      conviteInvalido: 'Este convite expirou ou já foi usado. Peça um novo convite a quem convidou você.',
    },
    usuarios: {
      naoEncontrado: 'Usuário não encontrado.',
      limite: 'Limite de {max} usuários por empresa atingido.',
      donoImutavel: 'O proprietário da conta não pode ser removido nem ter o perfil trocado.',
      proprioPerfil: 'Você não pode trocar o seu próprio perfil.',
      removerASi: 'Você não pode remover o seu próprio acesso.',
      jaAtivo: 'Este usuário já criou a senha: não há convite para reenviar.',
      aguardeReenvio: 'Aguarde {segundos} s para enviar outro convite a este usuário.',
      criado: 'Usuário adicionado. Convite enviado para {email}.',
      criadoSemConvite: 'Usuário adicionado, mas o convite não foi enviado.',
      atualizado: 'Usuário atualizado.',
      removido: 'Acesso de {nome} removido.',
      dadosSalvos: 'Dados salvos.',
      senhaAtualIncorreta: 'A senha atual está incorreta.',
      senhaAlterada: 'Senha alterada.',
      nomeObrigatorio: 'Informe o seu nome.',
    },
    email: {
      convite: {
        assunto: '{administradora} convidou você para o iSendIt',
        titulo: 'Você foi convidado para o iSendIt',
        intro: '{administradora} cadastrou {cliente} no iSendIt.',
        oQueE:
          'O iSendIt é onde você pede regras de firewall e objetos à equipe que administra o seu FortiGate e acompanha cada pedido.',
        acao: 'Para entrar, crie a sua senha:',
        botao: 'Criar minha senha',
        login: 'Seu login é {email}.',
        validade: 'O link vale por {dias} dias e só pode ser usado uma vez.',
        ignore: 'Se você não esperava este convite, ignore este e-mail.',
      },
      conviteUsuario: {
        assunto: '{quem} convidou você para acessar {empresa} no iSendIt',
        titulo: 'Você foi convidado para acessar {empresa}',
        intro: '{quem} convidou você para acessar {empresa} no iSendIt.',
        perfilAdmin:
          'Você entra como Admin: poderá trabalhar nos chamados e gerenciar a conta e as pessoas que têm acesso a ela.',
        perfilAnalista: 'Você entra como Analista: você poderá ver e abrir chamados e conversar neles.',
        acao: 'Para entrar, crie a sua senha:',
        botao: 'Criar minha senha',
        login: 'Seu login é {email}.',
        validade: 'O link vale por {dias} dias e só pode ser usado uma vez.',
        ignore: 'Se você não esperava este convite, ignore este e-mail.',
      },
      responsavel: {
        assunto: 'Você é o responsável pelo chamado {chamado}',
        intro: '{quem} definiu você como responsável pelo chamado {chamado} ({nome}).',
        localidade: 'Localidade: {localidade}',
        botao: 'Abrir o chamado',
        rodape:
          'Para não receber estes avisos, desligue "Avisar por e-mail sobre mensagens nos chamados" em Configurações > Preferências.',
      },
      conversa: {
        assuntoMensagem: 'Nova mensagem no chamado {chamado}: {nome}',
        assuntoComentario: 'Novo comentário no chamado {chamado}: {nome}',
        assuntoAguardando: 'Chamado {chamado} aguarda sua ação: {nome}',
        assuntoStatusCliente: '{empresa} mudou o chamado {chamado} para {status}',
        introMensagem: '{empresa} escreveu no chamado {chamado} ({nome}).',
        introComentario:
          '{empresa} mudou o status do chamado {chamado} ({nome}) para "{status}" e deixou um comentário.',
        introAguardando:
          '{empresa} mudou o chamado {chamado} ({nome}) para "Aguardando cliente": falta você validar ou fazer algo.',
        introStatusCliente: '{empresa} mudou o status do chamado {chamado} ({nome}) para "{status}".',
        localidade: 'Localidade: {localidade}',
        botao: 'Abrir o chamado',
        privacidade: 'Por segurança, o texto não vai no e-mail: abra o chamado para ler a conversa.',
        rodape: 'Para não receber estes avisos, desligue em Configurações > Preferências.',
        status: {
          aberto: 'Aberto',
          em_andamento: 'Em andamento',
          aguardando_cliente: 'Aguardando cliente',
          concluido: 'Concluído',
          cancelado: 'Cancelado',
        },
      },
      cadastro: {
        assunto: 'Confirme seu e-mail para começar no iSendIt',
        titulo: 'Confirme seu e-mail',
        ola: 'Olá, {nome}!',
        intro: 'Recebemos o cadastro de {empresa} no iSendIt.',
        teste: 'O seu teste de {dias} dias do plano Pro começa quando você confirmar o e-mail e criar a sua senha.',
        botao: 'Confirmar e criar senha',
        login: 'Seu login será {email}.',
        validade: 'O link vale por {validade} dias e só pode ser usado uma vez.',
        ignore: 'Se não foi você, ignore este e-mail.',
      },
      jaTemConta: {
        assunto: 'Você já tem uma conta no iSendIt',
        titulo: 'Você já tem uma conta',
        intro: 'Alguém (talvez você) tentou criar uma conta no iSendIt com {email}, mas este e-mail já tem uma conta.',
        entrar: 'Para entrar, use a página de login:',
        botao: 'Entrar no iSendIt',
        esqueci: 'Não lembra a senha? Use "Esqueci minha senha" na página de login: {link}',
        ignore: 'Se não foi você, ignore este e-mail: nada mudou na sua conta.',
      },
      reset: {
        assunto: 'Recuperação de Senha',
        intro: 'Você solicitou a recuperação de senha. Clique no link abaixo para resetar sua senha:',
        link: 'Resetar senha',
        rodape:
          'Este link é válido por 30 minutos e só pode ser usado uma vez. Se você não fez essa solicitação, ignore este e-mail.',
      },
      tarefa: {
        assuntoRegra: '[ISENDIT] Nova solicitação de regra de Firewall criada',
        assuntoObjeto: '[ISENDIT] Nova solicitação de configuração de {tipo}',
        scriptRegra: 'Script para a criação da regra:',
        scriptObjeto: 'Script para a criação de {tipo}:',
        maisInfo: 'Mais informações em:',
        detalhes: 'Informações detalhadas:',
        observacao: 'Observação:',
        rodape: 'Este email foi enviado através da plataforma iSendit',
        campos: {
          localidade: 'Localidade',
          nomeRegra: 'Nome da Regra',
          interfaceOrigem: 'Interface Origem',
          interfaceDestino: 'Interface Destino',
          objetoOrigem: 'Objeto Origem',
          grupos: 'Grupo(s)',
          usuarios: 'User(s)',
          objetoDestino: 'Objeto Destino',
          acao: 'Ação',
          porta: 'Porta',
          nat: 'NAT',
          descricao: 'Descrição',
          nomeObjeto: 'Nome do Objeto',
          fqdn: 'FQDN',
          membros: 'Membros',
          ip: 'IP',
          mascara: 'Máscara',
        },
        aceitar: 'Aceitar',
        recusar: 'Recusar',
        natAtivado: 'Ativado',
        natDesativado: 'Desativado',
      },
    },
  },

  en: {
    http: {
      jsonInvalido: 'The request body is not valid JSON.',
      jsonObjeto: 'The request body must be a JSON object.',
      configuracao: 'The server is not configured. Please contact the administrator.',
      metodo: 'Method not allowed',
      contentType: 'Send the body as application/json.',
      acaoDesconhecida: 'Unknown action',
      semToken: 'Log in to continue.',
      sessaoInvalida: 'Your session has expired. Please log in again.',
      papel: "You don't have permission to do this.",
      perfil: 'Your role does not allow this action.',
      dadosInvalidos: 'Invalid data.',
      interno: 'Internal error',
    },
    empresa: {
      semPai: 'Your company is not linked to a provider.',
      naoEncontrada: 'Company not found.',
      dadosMudaram: "Your company's details have changed. Please log in again.",
      paiNaoEncontrada: 'The linked provider was not found.',
    },
    rotulos: {
      link: 'the link',
      email: 'the email',
      nomeRegra: 'the rule name',
      porta: 'the service',
      interfaceOrigem: 'the source interface',
      interfaceDestino: 'the destination interface',
      objetoOrigem: 'the source object',
      objetoDestino: 'the destination object',
      usuarios: 'the users',
      grupos: 'the groups',
      descricao: 'the description',
      observacao: 'the note',
      localidade: 'the site',
      nomeObjeto: 'the object name',
      ip: 'the IP',
      mascara: 'the mask',
      fqdn: 'the FQDN',
      membros: 'the members',
      nomeLocalidade: 'the site name',
      novoNome: 'the new name',
      nomeInterface: 'the interface name',
      nomeCliente: 'the client name',
      nomePessoa: 'the name',
      nomeResponsavel: "the contact person's name",
      nomeEmpresa: 'the company name',
      mensagem: 'the message',
      comentario: 'the comment',
    },
    validacao: {
      informe: 'Enter {rotulo}.',
      max: '{Rotulo} must be at most {max} characters.',
      deveSerTexto: '{Rotulo} must be text.',
      umaLinha: '{Rotulo} cannot contain line breaks or control characters.',
      tarefaInvalida: 'Invalid task.',
      statusInvalido: 'Invalid status.',
      buscaTexto: 'The search must be text.',
      buscaMax: 'The search must be at most {max} characters.',
      buscaLinha: 'The search cannot contain line breaks.',
      responsavelFiltro: 'Invalid assignee filter.',
      responsavelId: 'Invalid assignee.',
      cursorInvalido: 'Invalid pagination cursor.',
      limiteInvalido: 'Invalid limit.',
      limiteMax: 'The maximum limit is {max}.',
      acao: 'The action must be accept or deny.',
      nat: 'NAT must be enable or disable.',
      tipoObjeto: 'Invalid object type.',
      ip: 'Enter a valid IP address.',
      mascara: 'Enter the mask as /0 to /32.',
      fqdn: 'Enter the FQDN.',
      membros: 'Pick at least one member.',
      idioma: 'Invalid language. Use pt-BR, en or null (automatic).',
      senhaObrigatoria: 'The password is required.',
      novaSenha: 'Enter the new password.',
      senhaMin: 'The password must be at least {min} characters.',
      senhaMax: 'The password must be at most {max} characters.',
      arquivoConteudo: 'Send the file content.',
      arquivoVazio: 'The file is empty.',
      filhaObrigatoria: "Choose the site's client.",
      emailInvalido: 'Enter a valid email.',
      clienteInvalido: 'Invalid client.',
      excluirLocalidades: "Say whether the client's sites should be deleted.",
      controle: '{Rotulo} cannot contain control characters.',
      comentarioObrigatorio:
        'Write a comment to change to "Waiting on client": tell the client what they need to check or do.',
      preferenciaVazia: 'Send at least one preference to save.',
      emailMensagens: 'The email notice must be true or false.',
      eventoInvalido: 'Invalid event.',
      perfil: 'Invalid role. Use admin or analista.',
      usuarioInvalido: 'Invalid user.',
      alteracaoVazia: 'Say what should change.',
      nomeEmpresaMin: 'The company name must be at least {min} characters.',
    },
    conta: {
      loginInvalido: 'Incorrect email or password',
      esqueci: 'If this email is registered, the recovery instructions have been sent.',
      linkInvalido: 'Invalid or expired link. Request a new one under "Forgot password".',
      senhaRedefinida: 'Password reset successfully!',
      preferenciasSalvas: 'Preferences saved.',
      inativa: {
        teste_encerrado: 'Your trial has ended. Talk to us to keep using iSendIt.',
        expirada: 'Access to this account has expired. Talk to us to keep using iSendIt.',
        administradora_inativa: "{administradora}'s access to iSendIt is suspended. Talk to your provider to continue.",
      },
      limiteCadastros: 'Too many sign-ups right now. Try again in a few minutes.',
      signupEnviado: 'We sent a link to {email}. Check your inbox and spam folder.',
    },
    tarefas: {
      naoEncontrada: 'Task not found',
      statusNaoPermitido: 'Only the provider can set this status.',
      semResponsavel: 'Assign someone to the ticket before changing its status.',
      responsavelInvalido: 'This person cannot be assigned to this ticket.',
      responsavelAlterado: 'Assignee changed.',
      regraEnviada: 'Firewall rule submitted.',
      objetoEnviado: 'Address object submitted.',
      objetoDuplicado: 'An object with this name already exists on this site',
      atualizada: 'Task updated',
      apagada: 'Task deleted',
      mensagemEnviada: 'Message sent.',
      limiteMensagens: 'Limit of {max} messages per minute reached. Wait a moment and try again.',
    },
    rede: {
      localidadeNaoEncontrada: 'Site not found.',
      localidadeDuplicada: 'A site with this name already exists',
      localidadeCriada: 'Site created',
      localidadeAtualizada: 'Site updated',
      localidadeExcluida: 'Site, interfaces and objects deleted',
      arquivoGrande: 'The file is larger than 4 MB. Export only the sections you need.',
      nadaParaImportar: 'No data found to import.',
      importado: 'Interfaces and objects imported.',
      interfaceDuplicada: 'An interface with this name already exists on this site',
      interfaceCriada: 'Interface created',
      interfaceAtualizada: 'Interface updated',
      interfaceNaoEncontrada: 'Interface not found.',
      interfaceExcluida: 'Interface deleted',
      filhaInvalida: 'The selected client is not one of your clients.',
    },
    clientes: {
      naoEncontrado: 'Client not found.',
      emailEmUso: 'An account with this email already exists.',
      emailBloqueado: "The email is the client's login and cannot be changed after the account is created.",
      jaAtivo: 'This client has already set a password: there is no invitation to resend.',
      aguardeReenvio: 'Wait {segundos} s to send another invitation to this client.',
      limiteConvites: 'Limit of {max} invitations per hour reached. Try again later.',
      criado: 'Client added. Invitation sent to {email}.',
      criadoSemConvite: 'Client added, but the invitation was not sent.',
      atualizado: 'Client updated.',
      atualizadoConvite: 'Client updated. New invitation sent to {email}.',
      atualizadoSemConvite: 'Client updated, but the new invitation was not sent.',
      conviteReenviado: 'Invitation resent to {email}.',
      conviteFalhou: 'Could not send the invitation. Try again in a moment.',
      excluido: 'Client "{nome}" deleted.',
      conviteInvalido: 'This invitation has expired or was already used. Ask whoever invited you for a new one.',
    },
    usuarios: {
      naoEncontrado: 'User not found.',
      limite: 'Limit of {max} users per company reached.',
      donoImutavel: "The account owner can't be removed or have their role changed.",
      proprioPerfil: "You can't change your own role.",
      removerASi: "You can't remove your own access.",
      jaAtivo: 'This user has already set a password: there is no invitation to resend.',
      aguardeReenvio: 'Wait {segundos} s to send another invitation to this user.',
      criado: 'User added. Invitation sent to {email}.',
      criadoSemConvite: 'User added, but the invitation was not sent.',
      atualizado: 'User updated.',
      removido: "{nome}'s access removed.",
      dadosSalvos: 'Details saved.',
      senhaAtualIncorreta: 'The current password is incorrect.',
      senhaAlterada: 'Password changed.',
      nomeObrigatorio: 'Enter your name.',
    },
    email: {
      convite: {
        assunto: '{administradora} invited you to iSendIt',
        titulo: "You've been invited to iSendIt",
        intro: '{administradora} added {cliente} to iSendIt.',
        oQueE:
          'iSendIt is where you request firewall rules and objects from the team that manages your FortiGate and follow each request.',
        acao: 'To sign in, create your password:',
        botao: 'Create my password',
        login: 'Your login is {email}.',
        validade: 'The link is valid for {dias} days and can be used only once.',
        ignore: "If you weren't expecting this invitation, ignore this email.",
      },
      conviteUsuario: {
        assunto: '{quem} invited you to {empresa} on iSendIt',
        titulo: "You've been invited to {empresa}",
        intro: '{quem} invited you to access {empresa} on iSendIt.',
        perfilAdmin:
          "You'll join as Admin: you can work on tasks and manage the account and the people who can access it.",
        perfilAnalista: "You'll join as Analyst: you can view and open tasks and talk in them.",
        acao: 'To sign in, create your password:',
        botao: 'Create my password',
        login: 'Your login is {email}.',
        validade: 'The link is valid for {dias} days and can be used only once.',
        ignore: "If you weren't expecting this invitation, ignore this email.",
      },
      responsavel: {
        assunto: 'You were assigned ticket {chamado}',
        intro: '{quem} assigned you ticket {chamado} ({nome}).',
        localidade: 'Site: {localidade}',
        botao: 'Open the task',
        rodape: 'To stop these notices, turn off "Email me about messages on tasks" in Settings > Preferences.',
      },
      conversa: {
        assuntoMensagem: 'New message on task {chamado}: {nome}',
        assuntoComentario: 'New comment on task {chamado}: {nome}',
        assuntoAguardando: 'Task {chamado} needs your action: {nome}',
        assuntoStatusCliente: '{empresa} changed ticket {chamado} to {status}',
        introMensagem: '{empresa} wrote on task {chamado} ({nome}).',
        introComentario: '{empresa} changed task {chamado} ({nome}) to "{status}" and left a comment.',
        introAguardando:
          '{empresa} changed task {chamado} ({nome}) to "Waiting on client": you need to check or do something.',
        introStatusCliente: '{empresa} changed the status of task {chamado} ({nome}) to "{status}".',
        localidade: 'Site: {localidade}',
        botao: 'Open the task',
        privacidade: 'For security, the text is not included in this email: open the task to read the conversation.',
        rodape: 'To stop these notices, turn them off in Settings > Preferences.',
        status: {
          aberto: 'Open',
          em_andamento: 'In progress',
          aguardando_cliente: 'Waiting on client',
          concluido: 'Done',
          cancelado: 'Canceled',
        },
      },
      cadastro: {
        assunto: 'Confirm your e-mail to start using iSendIt',
        titulo: 'Confirm your e-mail',
        ola: 'Hi, {nome}!',
        intro: 'We received the sign-up of {empresa} on iSendIt.',
        teste: 'Your {dias}-day trial of the Pro plan starts when you confirm your e-mail and create your password.',
        botao: 'Confirm and create password',
        login: 'Your login will be {email}.',
        validade: 'The link is valid for {validade} days and can be used only once.',
        ignore: "If this wasn't you, ignore this e-mail.",
      },
      jaTemConta: {
        assunto: 'You already have an iSendIt account',
        titulo: 'You already have an account',
        intro:
          'Someone (maybe you) tried to create an iSendIt account with {email}, but this e-mail already has an account.',
        entrar: 'To sign in, use the login page:',
        botao: 'Sign in to iSendIt',
        esqueci: 'Forgot your password? Use "Forgot password" on the login page: {link}',
        ignore: "If this wasn't you, ignore this e-mail: nothing changed in your account.",
      },
      reset: {
        assunto: 'Password recovery',
        intro: 'You asked to recover your password. Click the link below to reset it:',
        link: 'Reset password',
        rodape:
          "This link is valid for 30 minutes and can be used only once. If you didn't ask for this, ignore this email.",
      },
      tarefa: {
        assuntoRegra: '[ISENDIT] New firewall rule request',
        assuntoObjeto: '[ISENDIT] New {tipo} request',
        scriptRegra: 'Script to create the rule:',
        scriptObjeto: 'Script to create the {tipo}:',
        maisInfo: 'More information at:',
        detalhes: 'Details:',
        observacao: 'Note:',
        rodape: 'This email was sent by the iSendIt platform',
        campos: {
          localidade: 'Site',
          nomeRegra: 'Rule name',
          interfaceOrigem: 'Source interface',
          interfaceDestino: 'Destination interface',
          objetoOrigem: 'Source object',
          grupos: 'Group(s)',
          usuarios: 'User(s)',
          objetoDestino: 'Destination object',
          acao: 'Action',
          porta: 'Service',
          nat: 'NAT',
          descricao: 'Description',
          nomeObjeto: 'Object name',
          fqdn: 'FQDN',
          membros: 'Members',
          ip: 'IP',
          mascara: 'Mask',
        },
        aceitar: 'accept',
        recusar: 'deny',
        natAtivado: 'Enabled',
        natDesativado: 'Disabled',
      },
    },
  },
};

function resolver(dicionario, chave) {
  return chave
    .split('.')
    .reduce((atual, parte) => (atual && typeof atual === 'object' ? atual[parte] : undefined), dicionario);
}

const maiuscula = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);

/** `true` se a chave existe no dicionário pt-BR (a base). */
export const ehChave = (chave) => typeof resolver(MENSAGENS[IDIOMA_PADRAO], chave) === 'string';

/** Texto da chave no idioma, com `{vars}`. Chave ausente no idioma cai no pt-BR; ausente nos dois, a própria chave. */
export function msg(idioma, chave, vars = {}) {
  const dic = MENSAGENS[idiomaValido(idioma)];
  const modelo = resolver(dic, chave) ?? resolver(MENSAGENS[IDIOMA_PADRAO], chave);
  if (typeof modelo !== 'string') return chave;
  const valores = { ...vars };
  if (typeof vars.rotulo === 'string') {
    const rotulo = resolver(dic, `rotulos.${vars.rotulo}`) ?? vars.rotulo;
    valores.rotulo = rotulo;
    valores.Rotulo = maiuscula(rotulo);
  }
  return modelo.replace(/\{(\w+)\}/g, (inteiro, nome) => (nome in valores ? String(valores[nome]) : inteiro));
}

/** Objeto inteiro de uma área (ex.: rótulos do e-mail), no idioma. */
export function bloco(idioma, chave) {
  return resolver(MENSAGENS[idiomaValido(idioma)], chave) ?? resolver(MENSAGENS[IDIOMA_PADRAO], chave);
}

const MARCADOR = '\u0000i18n:';

/** Mensagem de schema zod: um marcador que o `defineEndpoint` traduz no idioma da requisição. */
export const m = (chave, vars) => `${MARCADOR}${JSON.stringify([chave, vars ?? {}])}`;

/** Marcador → texto no idioma. Qualquer outro texto passa como está. */
export function traduzir(idioma, texto) {
  if (typeof texto !== 'string' || !texto.startsWith(MARCADOR)) return texto;
  try {
    const [chave, vars] = JSON.parse(texto.slice(MARCADOR.length));
    return msg(idioma, chave, vars);
  } catch {
    return texto;
  }
}

/** Para os testes de paridade entre os idiomas. */
export const _MENSAGENS = MENSAGENS;
