// @vitest-environment jsdom
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { expect, test } from 'vitest';
import { destinoSeguro, MAIS, menuDe, noMenu, podeVer, telaDe, telaDeCima, telaInicial, TELAS } from './telas';

test('cada menu tem os itens da seção 5, na ordem', () => {
  const nomes = (papel: Parameters<typeof menuDe>[0]) => menuDe(papel).map((tela) => tela.titulo);
  expect(nomes('cliente')).toEqual(['Início', 'Catálogo', 'Pedidos', 'Notas']);
  expect(nomes('admin')).toEqual(['Pedidos', 'Coleta', 'Entregas', 'Notas', 'Mais']);
  expect(nomes('funcionario')).toEqual(['Hoje', 'Coleta', 'Entregas', 'Receber']);
  expect(nomes('fornecedor')).toEqual(['Minhas entregas']);
  expect(TELAS.filter((tela) => tela.dentroDe === MAIS).map((tela) => tela.titulo)).toEqual([
    'Financeiro', 'Venda na pedra', 'Receber', 'Produtos', 'Unidades', 'Preços do dia', 'Clientes', 'Fornecedores', 'Perdas', 'Estoque', 'Equipe', 'Configurações',
  ]);
  expect([telaInicial('cliente'), telaInicial('admin'), telaInicial('funcionario'), telaInicial('fornecedor')]).toEqual([
    '/cliente/inicio/', '/equipe/pedidos/', '/equipe/hoje/', '/fornecedor/entregas/',
  ]);
});

test('só abre tela da tabela, para o papel certo', () => {
  expect(podeVer('cliente', telaDe('/cliente/notas'))).toBe(true);
  expect(podeVer('cliente', telaDe('/equipe/hoje/'))).toBe(false);
  for (const papel of ['admin', 'funcionario'] as const) expect(podeVer(papel, telaDe('/cliente/notas/ver/'))).toBe(false);
  expect(telaDeCima('cliente', telaDe('/cliente/notas/ver/')!)).toBe('/cliente/notas/');
  expect(podeVer('admin', telaDe('/equipe/receber/'))).toBe(true);
  for (const caminho of ['/equipe/receber/pagamento/', '/equipe/receber/credito/', '/equipe/receber/estornar/']) expect(podeVer('funcionario', telaDe(caminho))).toBe(false);
  expect(podeVer('admin', telaDe('/equipe/hoje/'))).toBe(false);
  for (const caminho of ['/equipe/pedidos/', '/equipe/pedidos/aguardando/', '/equipe/pedidos/por-produto/', '/equipe/pedidos/emitir/', '/equipe/pedidos/encomendas/', '/equipe/pedidos/encomendas/nova/', '/equipe/pedidos/encomendas/ver/', '/equipe/pedidos/encomendas/preco/', '/equipe/pedidos/encomendas/cancelar/']) expect(podeVer('funcionario', telaDe(caminho))).toBe(false);
  for (const tela of ['', 'a-receber/', 'a-pagar/', 'lancamentos/', 'lancar/', 'lancamento/', 'anular/', 'exportar/', 'recebido/', 'mais-vendidos/']) expect(podeVer('funcionario', telaDe(`/equipe/mais/financeiro/${tela}`))).toBe(false);
  for (const caminho of ['/equipe/mais/estoque/', '/equipe/mais/estoque/contar/']) expect(podeVer('funcionario', telaDe(caminho))).toBe(false);
  expect(podeVer('admin', telaDe('/equipe/outra/'))).toBe(false);
  // O fornecedor só abre a dele e Conta, e ninguém mais abre a dele.
  expect(TELAS.filter((tela) => podeVer('fornecedor', tela)).map(({ caminho }) => caminho)).toEqual(['/fornecedor/entregas/', '/conta/']);
  for (const papel of ['admin', 'funcionario', 'cliente'] as const) expect(podeVer(papel, telaDe('/fornecedor/entregas/'))).toBe(false);
  for (const tela of ['pessoas/', 'pessoa-nova/', 'pessoa/']) expect(podeVer('funcionario', telaDe(`/equipe/mais/fornecedores/${tela}`))).toBe(false);
});

test('a tela de cima e o item do menu dependem do papel', () => {
  const de = (papel: 'admin' | 'funcionario', caminho: string) => [telaDeCima(papel, telaDe(caminho)!), noMenu(papel, telaDe(caminho)!)];
  expect(de('admin', '/equipe/hoje/pedir/')).toEqual(['/equipe/pedidos/', '/equipe/pedidos/']);
  expect(de('funcionario', '/equipe/hoje/pedir/')).toEqual(['/equipe/hoje/', '/equipe/hoje/']);
  expect(de('admin', '/equipe/hoje/pedir/revisar/')).toEqual(['/equipe/hoje/pedir/catalogo/', '/equipe/pedidos/']);
  expect(de('funcionario', '/equipe/hoje/pedir/revisar/')).toEqual(['/equipe/hoje/pedir/catalogo/', '/equipe/hoje/']);
  expect(de('admin', '/equipe/hoje/item/')).toEqual(['/equipe/pedidos/aguardando/', '/equipe/pedidos/']);
  expect(de('admin', '/equipe/pedidos/por-produto/')).toEqual(['/equipe/pedidos/', '/equipe/pedidos/']);
  expect(de('admin', '/equipe/pedidos/encomendas/')).toEqual(['/equipe/pedidos/', '/equipe/pedidos/']);
  expect(de('admin', '/equipe/pedidos/encomendas/nova/')).toEqual(['/equipe/pedidos/encomendas/', '/equipe/pedidos/']);
  expect(de('admin', '/equipe/pedidos/encomendas/preco/')).toEqual(['/equipe/pedidos/encomendas/ver/', '/equipe/pedidos/']);
  expect(de('admin', '/equipe/pedidos/')).toEqual([undefined, '/equipe/pedidos/']);
  expect(de('admin', '/equipe/receber/')).toEqual(['/equipe/mais/', '/equipe/mais/']);
  expect(de('funcionario', '/equipe/receber/')).toEqual([undefined, '/equipe/receber/']);
  expect(de('admin', '/equipe/pedra/')).toEqual(['/equipe/mais/', '/equipe/mais/']);
  expect(de('funcionario', '/equipe/pedra/')).toEqual(['/equipe/receber/', '/equipe/receber/']);
  expect(de('funcionario', '/equipe/pedra/vendas/')).toEqual(['/equipe/pedra/', '/equipe/receber/']);
  expect(podeVer('funcionario', telaDe('/equipe/pedra/anular/'))).toBe(false);
  expect(de('admin', '/conta/')).toEqual([undefined, undefined]);
  // De qualquer tela, sempre se chega ao menu, por telas que a pessoa pode ver.
  for (const papel of ['admin', 'funcionario', 'cliente', 'fornecedor'] as const) {
    for (const tela of TELAS.filter((t) => podeVer(papel, t) && t.caminho !== '/conta/')) {
      const deCima = telaDeCima(papel, tela);
      expect([tela.caminho, deCima === undefined || podeVer(papel, telaDe(deCima))]).toEqual([tela.caminho, true]);
      expect(menuDe(papel).map(({ caminho }) => caminho)).toContain(noMenu(papel, tela));
    }
  }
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
