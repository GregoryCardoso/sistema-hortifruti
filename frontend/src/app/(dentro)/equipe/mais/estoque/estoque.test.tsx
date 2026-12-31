// @vitest-environment jsdom
// Estoque e Contar produto, dentro da moldura e com uma API falsa.
import '@testing-library/jest-dom/vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import Area from '@/components/Area';
import QueryProvider from '@/components/QueryProvider';
import type { Contagem, Estoque, LinhaDoEstoque, NovaContagem, OpcoesDaColeta } from '@/types/api';
import ContarProduto from './contar/ContarProduto';
import ListaDoEstoque from './ListaDoEstoque';

const router = { replace: vi.fn(), push: vi.fn() };
vi.mock('next/navigation', () => ({
  useRouter: () => router, usePathname: () => window.location.pathname, useSearchParams: () => new URLSearchParams(window.location.search),
}));

const [TELA, CONTAR] = ['/equipe/mais/estoque/', '/equipe/mais/estoque/contar/'];
const linha = (dados: Partial<LinhaDoEstoque> = {}): LinhaDoEstoque => ({
  tipo: 'produto', id: 'tomate', nome: 'Tomate italiano', unidade: 'Caixa', unidadeId: 'caixa', conteudo: null, galpao: 3, aChegar: 10, comAChegar: 13, pedidos: 20, faltam: 7, contadoEm: '2026-12-30T17:10:00Z', ...dados,
});
const JILO = linha({ tipo: 'escrito', id: 'i1', nome: 'Jiló', unidade: 'Kg', unidadeId: 'kg', galpao: -2.5, aChegar: 0, comAChegar: -2.5, pedidos: 0, faltam: 0, contadoEm: null });
const OPCOES: OpcoesDaColeta = {
  produtos: [{ id: 'p', nome: 'Tomate italiano', unidades: [{ produtoUnidadeId: 'tomate', nome: 'Caixa', conteudo: null, aceitaFracao: false }] }],
  unidades: [{ id: 'caixa', nome: 'Caixa', aceitaFracao: false }, { id: 'kg', nome: 'Kg', aceitaFracao: true }],
  fornecedores: [],
};
const resposta = (corpo: unknown, status = 200) => new Response(JSON.stringify(corpo), { status });
const ok = (data: unknown) => resposta({ success: true, data });

let estoque: Estoque;
let semRede: boolean;
let perderResposta: boolean;
let gravadas: Map<string, Contagem>;
let enviados: NovaContagem[];
function contar(corpo: NovaContagem): Response {
  enviados.push(corpo);
  const repetido = gravadas.has(corpo.id);
  const produto = 'nome' in corpo ? { nome: corpo.nome, unidade: 'Kg' } : { nome: corpo.produtoUnidadeId === 'tomate' ? 'Tomate italiano' : 'Caqui', unidade: 'Caixa' };
  if (!repetido) gravadas.set(corpo.id, { id: corpo.id, ...produto, conteudo: null, quantidade: corpo.quantidade, contadoEm: '2026-12-30T18:00:00Z' });
  if (perderResposta) throw new TypeError('Failed to fetch');
  return ok({ contagem: gravadas.get(corpo.id), repetido });
}
beforeEach(() => {
  [estoque, semRede, perderResposta, gravadas, enviados] = [{ ligado: true, aguardando: 0, linhas: [JILO, linha()] }, false, false, new Map(), []];
  vi.stubGlobal('fetch', vi.fn(async (endereco: string, { method, body }: RequestInit) => {
    const caminho = `${method} ${new URL(endereco, 'http://localhost').pathname}`;
    if (caminho === 'GET /api/sessao') return ok({ usuario: { id: 'tio', nome: 'Tio', papel: 'admin' } });
    if (semRede) throw new TypeError('Failed to fetch');
    if (caminho === 'GET /api/estoque') return ok(estoque);
    if (caminho === 'GET /api/coleta/opcoes') return ok(OPCOES);
    if (caminho === 'POST /api/estoque/contagens') return contar(JSON.parse(body as string));
    return resposta({ success: false, error: { code: 'ROTA_NAO_ENCONTRADA', message: 'x' } }, 404);
  }));
});
afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

function abrir(conteudo: React.ReactNode, endereco: string) {
  window.history.replaceState(null, '', endereco);
  const { rerender } = render(<Area>{conteudo}</Area>, { wrapper: QueryProvider });
  return (outro: React.ReactNode, novo: string) => {
    window.history.replaceState(null, '', novo);
    rerender(<Area>{outro}</Area>);
  };
}
const main = () => within(screen.getByRole('main'));
const itens = () => main().queryAllByRole('listitem').map((li) => li.textContent);
const caminho = (nome: string) => screen.getByRole('link', { name: nome }).getAttribute('href')!.replace(/\/?(\?|$)/, '/$1');
const quantidade = (nome = 'Tomate italiano, Caixa') => screen.getByLabelText<HTMLInputElement>(`Quantidade de ${nome}`);
const digitar = (value: string, nome?: string) => fireEvent.change(quantidade(nome), { target: { value } });
const salvar = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar contagem' }));
const abrirContar = async (busca = '?produto=tomate') => {
  const irPara = abrir(<ContarProduto />, CONTAR + busca);
  await screen.findByText(/^Antes de contar, lance a coleta/);
  return irPara;
};
const voltou = () => waitFor(() => expect(router.replace).toHaveBeenCalledWith(TELA));

test('cada linha com os números do servidor: o que falta, o negativo e o que falta contar', async () => {
  estoque.aguardando = 2;
  abrir(<ListaDoEstoque />, TELA);
  await waitFor(() =>
    expect(itens()).toEqual([
      'Jiló, KgNo galpão: -2,5Confira os lançamentos.A chegar: 0Com o que vai chegar: -2,5Pedidos: 0Só desta vezFalta contarContar',
      'Tomate italiano, CaixaNo galpão: 3A chegar: 10Com o que vai chegar: 13Pedidos: 20Faltam 7Contado em 30/12, 14:10Contar',
    ])
  );
  expect(main().getByText('2 itens aguardando não entram na conta.')).toBeInTheDocument();
  expect(main().getByText('Venda na pedra só com o total não baixa o estoque.')).toBeInTheDocument();
  expect([caminho('Contar Jiló, Kg'), caminho('Contar Tomate italiano, Caixa'), caminho('Contar outro produto'), caminho('Voltar')]).toEqual([
    `${CONTAR}?nome=Jil%C3%B3&unidade=kg`, `${CONTAR}?produto=tomate`, CONTAR, '/equipe/mais/',
  ]);
});

test('a busca é sem acento e continua ao voltar; sem resultado, diz', async () => {
  const irPara = abrir(<ListaDoEstoque />, TELA);
  fireEvent.change(await screen.findByLabelText('Buscar produto'), { target: { value: 'jilo' } });
  expect(itens()).toHaveLength(1);
  irPara(<ContarProduto />, CONTAR);
  await screen.findByText(/^Antes de contar/);
  irPara(<ListaDoEstoque />, TELA);
  expect(await screen.findByLabelText('Buscar produto')).toHaveValue('jilo');
  fireEvent.change(screen.getByLabelText('Buscar produto'), { target: { value: 'uva' } });
  expect(main().getByText('Nenhum produto encontrado para “uva”.')).toBeInTheDocument();
});

test('antes da primeira contagem, nenhum número, só o convite para contar', async () => {
  estoque = { ligado: false, aguardando: 3, linhas: [] };
  abrir(<ListaDoEstoque />, TELA);
  await screen.findByText('Para começar, conte o que tem no galpão. Só o que acontecer depois da contagem entra na conta.');
  expect(screen.getByRole('main').textContent).not.toMatch(/\d/);
  expect(caminho('Contar produto')).toBe(CONTAR);
});

test('vindo do cartão, já abre no produto; vazio é erro, zero é zero, e volta com o aviso', async () => {
  const irPara = await abrirContar();
  expect(screen.getByRole('heading', { level: 2, name: 'Tomate italiano, Caixa' })).toBeInTheDocument();
  salvar();
  expect(screen.getByText('Diga quanto.')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Aumentar Tomate italiano, Caixa' }));
  fireEvent.click(screen.getByRole('button', { name: 'Diminuir Tomate italiano, Caixa' }));
  expect(quantidade()).toHaveValue('0');
  fireEvent.click(screen.getByRole('button', { name: 'Diminuir Tomate italiano, Caixa' }));
  expect(quantidade()).toHaveValue('0');
  for (const errado of ['', '2,5', '-1']) {
    digitar(errado);
    salvar();
    expect(quantidade()).toHaveFocus();
  }
  expect(enviados).toEqual([]);
  digitar('0');
  salvar();
  await voltou();
  expect(enviados).toEqual([{ id: expect.any(String), quantidade: 0, produtoUnidadeId: 'tomate' }]);
  irPara(<ListaDoEstoque />, TELA);
  expect(await screen.findByText('Contado: 0 Caixa de Tomate italiano.')).toBeInTheDocument();
});

test('sem vir de um cartão, começa na busca e aceita o nome escrito', async () => {
  await abrirContar('');
  fireEvent.change(screen.getByLabelText('Buscar produto'), { target: { value: 'Jiló' } });
  fireEvent.click(screen.getByRole('button', { name: 'Escrever o nome' }));
  fireEvent.change(screen.getByLabelText('Unidade'), { target: { value: 'kg' } });
  digitar('0,5', 'Jiló, Kg');
  salvar();
  await voltou();
  expect(enviados).toEqual([{ id: expect.any(String), quantidade: 0.5, nome: 'Jiló', unidadeId: 'kg' }]);
});

test('o que está no estoque e já saiu do catálogo também abre no produto', async () => {
  estoque.linhas.push(linha({ id: 'caqui', nome: 'Caqui' }));
  await abrirContar('?produto=caqui');
  digitar('4', 'Caqui, Caixa');
  salvar();
  await voltou();
  expect(enviados).toMatchObject([{ quantidade: 4, produtoUnidadeId: 'caqui' }]);
});

test('a resposta se perde: mantém o digitado, reenvia com o mesmo id, e avisa se o que valeu foi o primeiro', async () => {
  const irPara = await abrirContar();
  digitar('12');
  perderResposta = true;
  salvar();
  expect(await screen.findByRole('alert')).toHaveTextContent('Tente de novo: não vai contar duas vezes.');
  expect(quantidade()).toHaveValue('12');
  perderResposta = false;
  digitar('13');
  await waitFor(() => expect(screen.getByRole('button', { name: 'Salvar contagem' })).toBeEnabled());
  salvar();
  await voltou();
  expect(new Set(enviados.map(({ id }) => id)).size).toBe(1);
  irPara(<ListaDoEstoque />, TELA);
  expect(await screen.findByText(/^O primeiro envio já tinha chegado.*Ficou: 12 Caixa de Tomate italiano\./)).toBeInTheDocument();
});

test('sem internet, a lista mostra o aviso de sempre', async () => {
  semRede = true;
  abrir(<ListaDoEstoque />, TELA);
  expect(await screen.findByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
});
