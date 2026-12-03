// Textos da área logada nos dois idiomas. Importado pelo AppShell (chunk do app): quem só visita o site
// público não baixa nada disto. O inglês entra no dicionário inglês quando ele estiver em memória
// (adicionarTextos guarda até o dicionário chegar).
import { adicionarTextos } from './nucleo';
import appPtBR from './dicionarios/pt-BR/app';
import appEn from './dicionarios/en/app';

adicionarTextos('pt-BR', appPtBR);
adicionarTextos('en', appEn);
