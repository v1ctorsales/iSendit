import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import '@fontsource-variable/inter';
import './styles/globals.css';
import App from './App';
import { AuthProvider } from './contexts/AuthContext';
import { ThemeProvider } from './components/theme-provider';
import { TooltipProvider } from './components/ui/tooltip';
import { I18nProvider, carregarDicionario, estadoInicialI18n } from './i18n';

// Região e idioma decididos sem rede (URL, storage, fuso). Em inglês, o dicionário é baixado antes do
// primeiro render para a página não aparecer em português e trocar logo depois. Falhou? Abre em pt-BR.
const i18nInicial = estadoInicialI18n();

function renderizar() {
  const root = ReactDOM.createRoot(document.getElementById('root'));
  root.render(
    <React.StrictMode>
      <ThemeProvider defaultTheme="system">
        <I18nProvider inicial={i18nInicial}>
          <TooltipProvider>
            {/* O Router fica por fora do AuthProvider para o logout() poder redirecionar */}
            <BrowserRouter>
              <AuthProvider>
                <App />
              </AuthProvider>
            </BrowserRouter>
          </TooltipProvider>
        </I18nProvider>
      </ThemeProvider>
    </React.StrictMode>
  );
}

carregarDicionario(i18nInicial.idioma)
  .catch(() => {})
  .finally(renderizar);
