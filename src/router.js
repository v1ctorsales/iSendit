import { lazy } from 'react';

// Páginas por rota, carregadas sob demanda (React.lazy): quem abre o site público não baixa o app.
// /tarefas é uma tela só para Pai e Filha.
const named = (loader, name) => lazy(() => loader().then((m) => ({ default: m[name] })));

export const LoginPage = lazy(() => import('./components/PageLogin'));
export const ResetPW = lazy(() => import('./components/ResetPassword'));
export const ConvitePage = lazy(() => import('./components/Convite'));
// Cadastro de Administradora pelo site com o teste do Pro (migration 013).
export const CadastroPage = named(() => import('./features/cadastro/cadastro-page'), 'CadastroPage');
export const AppShell = named(() => import('./components/layout/app-shell'), 'AppShell');
export const FirewallPage = named(() => import('./features/regras/enviar-regra-page'), 'EnviarRegraPage');
export const ObjetosPage = named(() => import('./features/objetos/enviar-objeto-page'), 'EnviarObjetoPage');
export const PedirComIaPage = named(() => import('./features/ia/pedir-com-ia-page'), 'PedirComIaPage');
export const VpnPage = named(() => import('./features/vpn/enviar-vpn-page'), 'EnviarVpnPage');
export const EnviosPage = named(() => import('./features/tarefas/components/task-list'), 'TaskList');
export const ConfiguracoesPage = named(
  () => import('./features/configuracoes/configuracoes-page'),
  'ConfiguracoesPage'
);
export const AjudaPage = named(() => import('./features/ajuda/ajuda-page'), 'AjudaPage');

// Site público. Layout e landing vêm no pacote inicial: `/` é a porta de entrada de quem não está logado
// e carregá-los sob demanda criava uma cascata de downloads antes do primeiro texto (LCP).
export { PublicLayout } from './features/site/public-layout';
export { LandingPage } from './features/site/pages/landing-page';
export const ComoFuncionaPage = named(() => import('./features/site/pages/como-funciona-page'), 'ComoFuncionaPage');
export const PrecosPage = named(() => import('./features/site/pages/precos-page'), 'PrecosPage');
export const ContatoPage = named(() => import('./features/site/pages/contato-page'), 'ContatoPage');
export const NotFoundPage = named(() => import('./features/site/pages/not-found-page'), 'NotFoundPage');
