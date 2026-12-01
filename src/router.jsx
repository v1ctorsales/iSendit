import ResetPassword from './components/ResetPassword';
import PagePlano from './components/PagePlano';
import { TaskList } from './features/tarefas/components/task-list';
import { EnviarRegraPage } from './features/regras/enviar-regra-page';
import { EnviarObjetoPage } from './features/objetos/enviar-objeto-page';
import { ConfiguracoesPage } from './features/configuracoes/configuracoes-page';
import { AjudaPage } from './features/ajuda/ajuda-page';

// Páginas por rota. /tarefas é uma tela só para Pai e Filha.
const FirewallPage = EnviarRegraPage;
const ObjetosPage = EnviarObjetoPage;
const EnviosPage = TaskList;
const ResetPW = ResetPassword;
const SignUp = PagePlano;

export { FirewallPage, ObjetosPage, EnviosPage, ConfiguracoesPage, AjudaPage, ResetPW, SignUp };
