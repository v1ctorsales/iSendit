import { useEffect } from 'react';
import { SITE, SITE_URL } from '@/config/site';
import { useI18n } from '@/i18n';

function setMeta(attr, key, content) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(href) {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

/**
 * Título, descrição, canonical, Open Graph e Twitter Card da página, no idioma ativo.
 * `title` e `description` já chegam traduzidos (t() da página); sem eles, valem o slogan e a descrição do site.
 * Sem dependência nova: o app é SPA e só precisa trocar as tags no <head>. O og:locale acompanha o idioma
 * (I18nProvider). Observação: robôs que não executam JS leem os valores em pt-BR de index.html.
 */
export function usePageMeta({ title, description, path = '/', noindex = false }) {
  const { t, locale } = useI18n();
  const slogan = t('comum.site.slogan');
  const descricao = description ?? t('comum.site.descricao');

  useEffect(() => {
    const fullTitle = title ? `${title} | ${SITE.nome}` : `${SITE.nome}: ${slogan}`;
    const url = `${SITE_URL}${path}`;
    document.title = fullTitle;
    setMeta('name', 'description', descricao);
    setMeta('name', 'robots', noindex ? 'noindex' : 'index, follow');
    setMeta('property', 'og:title', fullTitle);
    setMeta('property', 'og:description', descricao);
    setMeta('property', 'og:url', url);
    setMeta('property', 'og:locale', locale.replace('-', '_'));
    setMeta('name', 'twitter:title', fullTitle);
    setMeta('name', 'twitter:description', descricao);
    setCanonical(url);
  }, [title, descricao, slogan, path, noindex, locale]);
}
