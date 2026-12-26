// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { destinoSeguro, MAIS, menuDe, podeVer, telaDe, telaInicial, TELAS } from './telas';

test('cada menu tem os itens da seção 5, na ordem', () => {
  const nomes = (papel: Parameters<typeof menuDe>[0]) => menuDe(papel).map((tela) => tela.titulo);
  expect(nomes('cliente')).toEqual(['Início', 'Catálogo', 'Pedidos', 'Notas']);
  expect(nomes('admin')).toEqual(['Hoje', 'Coleta', 'Entregas', 'Notas', 'Mais']);
  expect(nomes('funcionario')).toEqual(['Hoje', 'Coleta', 'Entregas', 'Receber']);
  expect(TELAS.filter((tela) => tela.dentroDe === MAIS).map((tela) => tela.titulo)).toEqual([
    'Financeiro', 'Produtos', 'Unidades', 'Preços do dia', 'Clientes', 'Equipe', 'Configurações',
  ]);
  expect([telaInicial('cliente'), telaInicial('admin'), telaInicial('funcionario')]).toEqual([
    '/cliente/inicio/', '/equipe/hoje/', '/equipe/hoje/',
  ]);
});

test('só abre tela da tabela, para o papel certo', () => {
  expect(podeVer('cliente', telaDe('/cliente/notas'))).toBe(true);
  expect(podeVer('cliente', telaDe('/equipe/hoje/'))).toBe(false);
  expect(podeVer('admin', telaDe('/equipe/receber/'))).toBe(false);
  expect(podeVer('funcionario', telaDe('/equipe/mais/financeiro/'))).toBe(false);
  expect(podeVer('admin', telaDe('/equipe/outra/'))).toBe(false);
});

test('a tabela e as páginas são as mesmas, com o mesmo título', () => {
  const pasta = path.join(process.cwd(), 'src/app/(dentro)');
  const paginas = readdirSync(pasta, { recursive: true, encoding: 'utf8' })
    .filter((arquivo) => path.basename(arquivo) === 'page.tsx')
    .map((arquivo) => ({
      caminho: `/${path.dirname(arquivo).split(path.sep).join('/')}/`,
      titulo: /metadata: Metadata = \{ title: '([^']+)' \}/.exec(readFileSync(path.join(pasta, arquivo), 'utf8'))?.[1],
    }));
  const ordenar = (lista: { caminho: string; titulo?: string }[]) =>
    lista.map(({ caminho, titulo }) => `${caminho} ${titulo}`).sort();
  expect(ordenar(paginas)).toEqual(ordenar(TELAS));
});

test('voltar só aceita tela daqui', () => {
  expect(destinoSeguro('/cliente/notas/?id=5')).toBe('/cliente/notas/?id=5');
  expect(destinoSeguro('/cliente/notas?id=5#x')).toBe('/cliente/notas/?id=5');
  expect(destinoSeguro(`${window.location.origin}/equipe/hoje/`)).toBe('/equipe/hoje/');
  for (const texto of [
    null, '', '/', '//site.com', '//site.com/cliente/notas/', '/\\site.com', '/\\site.com/cliente/notas/', 'https://site.com/cliente/notas/',
    'javascript:alert(1)', `blob:${window.location.origin}/cliente/notas/`, '/cliente/../entrar/', '/entrar/', '/api/sessao', '/nada/', 'http://', '\t//site.com',
  ]) {
    expect([texto, destinoSeguro(texto)]).toEqual([texto, '/']);
  }
});
