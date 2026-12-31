// Fornecedores pela API, com banco de verdade (RN60).
const { randomUUID } = require('crypto');
const request = require('supertest');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, ligar } = require('../../tests/loginApoio');

let banco;
let sistema;
let admin;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco);
  admin = await sistema.admin();
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});

const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
// Nome que nenhum outro teste deste arquivo usa.
let ultimo = 0;
const novo = (nome) => `${nome} ${(ultimo += 1)}`;
async function criar(dados = {}) {
  const res = await admin.chamar('post', '/fornecedores', { nome: novo('Sítio'), ...dados });
  expect(res.status).toBe(201);
  return res.body.data.fornecedor;
}
const buscar = async ({ id }) => (await admin.chamar('get', `/fornecedores/${id}`)).body.data.fornecedor;
const tudo = () => sql('select * from fornecedores order by id');

test('1: cria só com o nome; telefone e documento vazios viram null', async () => {
  const nome = novo('Seu Zé');
  const soNome = await criar({ nome: `  ${nome} ` });
  expect(soNome).toEqual({ id: expect.any(String), nome, telefone: null, documento: null, ativo: true, versao: 1 });
  expect(await buscar(soNome)).toEqual(soNome);
  expect(await criar({ telefone: ' ', documento: '' })).toMatchObject({ telefone: null, documento: null });
  expect((await criar({ telefone: '(10) 90000-0051' })).telefone).toBe('10900000051');
});

test('5: documento errado é aceito ao criar e ao editar, e fica como foi digitado; dá para tirar', async () => {
  for (const documento of ['123', '111.111.111-11', '529.982.247-24', '12.abc.345/01de-35']) {
    const fornecedor = await criar({ documento });
    expect(fornecedor.documento).toBe(documento);
    const editar = (dados) => admin.chamar('put', `/fornecedores/${fornecedor.id}`, { nome: fornecedor.nome, ...dados });
    expect((await editar({ documento: `${documento}9`, versao: 1 })).body.data.fornecedor.documento).toBe(`${documento}9`);
    expect((await editar({ documento: '', versao: 2 })).body.data.fornecedor).toEqual({ ...fornecedor, documento: null, versao: 3 });
  }
});

test('6: lista em ordem, também os desativados, sem documento', async () => {
  const z = await criar({ nome: 'Zé do Morro', documento: '529.982.247-25', telefone: '10900000052' });
  const a = await criar({ nome: 'Água Boa' });
  await admin.chamar('patch', `/fornecedores/${a.id}`, { ativo: false });
  const res = await admin.chamar('get', '/fornecedores');
  const { fornecedores } = res.body.data;
  expect(fornecedores[0]).toEqual({ id: a.id, nome: 'Água Boa', telefone: null, ativo: false, faltaPagarCentavos: 0, semPreco: 0 });
  expect(fornecedores.at(-1)).toEqual({ id: z.id, nome: 'Zé do Morro', telefone: '10900000052', ativo: true, faltaPagarCentavos: 0, semPreco: 0 });
  expect(res.text).not.toMatch(/documento|529\.982/);
});

test('1: nome igual, com outra escrita, é recusado ao criar e ao editar, também contra um desativado', async () => {
  const joao = await criar({ nome: 'Seu João' });
  const outro = await criar();
  const tentar = async (nome) => [
    await admin.chamar('post', '/fornecedores', { nome }), await admin.chamar('put', `/fornecedores/${outro.id}`, { nome, versao: 1 }),
  ];
  for (const [ativo, mensagem] of [
    [true, 'Já existe um fornecedor com este nome.'], [false, 'Já existe um fornecedor desativado com este nome. Reative em vez de criar outro.'],
  ]) {
    await admin.chamar('patch', `/fornecedores/${joao.id}`, { ativo });
    for (const nome of ['seu joao', ' SEU  JOÃO', 'Seu Joa\u0303o']) {
      for (const res of await tentar(nome)) expect([...erroDe(res), res.body.error.message]).toEqual([409, 'NOME_REPETIDO', 'nome', mensagem]);
    }
  }
  // O próprio pode corrigir a escrita, e um cliente pode ter o mesmo nome.
  expect((await admin.chamar('put', `/fornecedores/${joao.id}`, { nome: 'SEU JOÃO', versao: 1 })).body.data.fornecedor).toEqual({ ...joao, nome: 'SEU JOÃO', ativo: false, versao: 2 });
  expect((await admin.chamar('post', '/clientes', { nome: 'Seu João', telefone: '10900000053' })).status).toBe(201);
});

test('1: dez criações ao mesmo tempo deixam uma só', async () => {
  const nome = novo('Corrida');
  const respostas = await Promise.all(Array.from({ length: 10 }, (_, i) => admin.chamar('post', '/fornecedores', { nome: i % 2 ? nome : nome.toUpperCase() })));
  expect(respostas.map((r) => r.status).sort()).toEqual([201, ...Array(9).fill(409)]);
  for (const r of respostas.filter(({ status }) => status === 409)) expect(r.body.error.code).toBe('NOME_REPETIDO');
});

test('2: com a versão antiga é recusado; duas edições juntas salvam uma', async () => {
  const fornecedor = await criar();
  const nomes = [novo('Um'), novo('Dois')];
  const editar = (nome, versao) => admin.chamar('put', `/fornecedores/${fornecedor.id}`, { nome, versao });
  const respostas = await Promise.all(nomes.map((nome) => editar(nome, 1)));
  expect(respostas.map((r) => r.status).sort()).toEqual([200, 409]);
  for (const recusada of [respostas.find((r) => r.status === 409), await editar(novo('Três'), 1)]) {
    expect([...erroDe(recusada), recusada.body.error.message]).toEqual([
      409, 'FORNECEDOR_MUDOU', undefined, 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.',
    ]);
  }
  expect(await buscar(fornecedor)).toEqual(respostas.find((r) => r.status === 200).body.data.fornecedor);
});

test('2: desativar e reativar, também repetido, mantêm o cadastro e a versão', async () => {
  const fornecedor = await criar({ telefone: '10900000054', documento: '123' });
  for (const ativo of [false, false, true, true]) {
    expect((await admin.chamar('patch', `/fornecedores/${fornecedor.id}`, { ativo })).body.data.fornecedor).toEqual({ ...fornecedor, ativo });
  }
  expect(erroDe(await admin.chamar('delete', `/fornecedores/${fornecedor.id}`))).toEqual([404, 'ROTA_NAO_ENCONTRADA', undefined]);
  expect(await buscar(fornecedor)).toEqual(fornecedor);
});

test('dados errados e id que não existe são recusados, e nada muda', async () => {
  const { id } = await criar();
  const certo = { nome: novo('Certo') };
  const antes = await tudo();
  for (const [dados, ...esperado] of [
    [{ nome: undefined }, 'CAMPO_OBRIGATORIO', 'nome'],
    [{ nome: ' ' }, 'CAMPO_OBRIGATORIO', 'nome'],
    [{ nome: '--' }, 'CAMPO_INVALIDO', 'nome'],
    [{ nome: 'a'.repeat(81) }, 'TEXTO_LONGO', 'nome'],
    [{ telefone: '90000-0054' }, 'TELEFONE_INVALIDO', 'telefone'],
    [{ telefone: 1 }, 'CAMPO_INVALIDO', 'telefone'],
    [{ documento: '1'.repeat(21) }, 'TEXTO_LONGO', 'documento'],
    [{ documento: 1 }, 'CAMPO_INVALIDO', 'documento'],
    [{ ativo: false }, 'CAMPO_DESCONHECIDO', undefined],
  ]) {
    expect([dados, ...erroDe(await admin.chamar('post', '/fornecedores', { ...certo, ...dados }))]).toEqual([dados, 400, ...esperado]);
    expect([dados, ...erroDe(await admin.chamar('put', `/fornecedores/${id}`, { ...certo, versao: 1, ...dados }))]).toEqual([dados, 400, ...esperado]);
  }
  expect(erroDe(await admin.chamar('put', `/fornecedores/${id}`, certo))).toEqual([400, 'CAMPO_OBRIGATORIO', 'versao']);
  for (const errado of ['x', randomUUID()]) {
    for (const [metodo, corpo] of [['get'], ['put', { ...certo, versao: 1 }], ['patch', { ativo: false }]]) {
      expect([metodo, ...erroDe(await admin.chamar(metodo, `/fornecedores/${errado}`, corpo))]).toEqual([metodo, 404, 'FORNECEDOR_NAO_ENCONTRADO', undefined]);
    }
  }
  expect(await tudo()).toEqual(antes);
});

test('3 e 6: funcionário e cliente recebem 403 em todas as rotas, sem nenhum dado, e nada muda', async () => {
  const { id } = await criar({ nome: 'Segredo do Sítio', documento: '529.982.247-25' });
  const antes = await tudo();
  const cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000055'));
  for (const [quem, ...esperado] of [
    [sistema.navegador(), 401, 'SEM_SESSAO', undefined], [cliente, 403, 'SEM_PERMISSAO', undefined], [await sistema.dentro(FUNCIONARIO), 403, 'SEM_PERMISSAO', undefined],
  ]) {
    for (const [metodo, url, corpo] of [
      ['get', ''], ['get', `/${id}`], ['post', '', { nome: 'Invasor' }], ['put', `/${id}`, { nome: 'Invasor', versao: 1 }], ['patch', `/${id}`, { ativo: false }],
    ]) {
      const res = await quem.chamar(metodo, `/fornecedores${url}`, corpo);
      expect([metodo, ...erroDe(res)]).toEqual([metodo, ...esperado]);
      expect(res.text).not.toMatch(/Segredo|529\.982/);
    }
  }
  expect(await tudo()).toEqual(antes);
  const semOrigem = await request(sistema.servidor).post('/api/fornecedores').set({ Host: 'localhost', Cookie: `sessao=${admin.cookies.sessao}` }).send({ nome: 'X' });
  expect(erroDe(semOrigem)).toEqual([403, 'ORIGEM_RECUSADA', undefined]);
});

test('a leitura passa pelo RLS: sem a política, nem o admin vê', async () => {
  const { id } = await criar();
  await sql('drop policy ler on fornecedores');
  try {
    expect((await admin.chamar('get', '/fornecedores')).body.data.fornecedores).toEqual([]);
    expect((await admin.chamar('get', `/fornecedores/${id}`)).status).toBe(404);
  } finally {
    await sql("create policy ler on fornecedores for select using ((select meu_papel()) = 'admin')");
  }
});
