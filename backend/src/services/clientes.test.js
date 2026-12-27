// Clientes e endereços pela API, com banco de verdade.
const { randomUUID } = require('crypto');
const request = require('supertest');
const { lerComo } = require('../config/transacao');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, SENHA, ligar } = require('../../tests/loginApoio');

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
async function criarCliente(dados = {}) {
  const res = await admin.chamar('post', '/clientes', { nome: novo('Mercado'), telefone: '10900000050', ...dados });
  expect(res.status).toBe(201);
  return res.body.data.cliente;
}
async function criarEndereco(cliente, dados = {}) {
  const res = await admin.chamar('post', `/clientes/${cliente.id}/enderecos`, { descricao: novo('Rua A,'), ...dados });
  expect(res.status).toBe(201);
  return res.body.data.endereco;
}
const buscar = async ({ id }) => (await admin.chamar('get', `/clientes/${id}`)).body.data.cliente;

describe('clientes', () => {
  test('cria só com nome e telefone; documento vazio vira null e CNPJ com letras é aceito', async () => {
    const nome = novo('Padaria');
    const cliente = await criarCliente({ nome: `  ${nome} `, telefone: '(10) 90000-0051', documento: ' ' });
    expect(cliente).toEqual({ id: expect.any(String), nome, telefone: '10900000051', documento: null, ativo: true, versao: 1, enderecos: [] });
    expect((await criarCliente({ documento: '12.ABC.345/01DE-35' })).documento).toBe('12.ABC.345/01DE-35');
    expect((await criarCliente()).documento).toBeNull();
  });

  test('lista em ordem, sem documento e com os endereços ativos contados', async () => {
    const z = await criarCliente({ nome: 'Zé da Feira', documento: '111' });
    const a = await criarCliente({ nome: 'Água Boa' });
    const rua = await criarEndereco(a);
    await criarEndereco(a);
    await admin.chamar('patch', `/clientes/${a.id}/enderecos/${rua.id}`, { ativo: false });
    const { clientes } = (await admin.chamar('get', '/clientes')).body.data;
    expect(clientes[0]).toEqual({ id: a.id, nome: 'Água Boa', telefone: a.telefone, ativo: true, enderecosAtivos: 1 });
    expect(clientes.at(-1)).toEqual({ id: z.id, nome: 'Zé da Feira', telefone: z.telefone, ativo: true, enderecosAtivos: 0 });
  });

  test('nome igual, com outra escrita, é recusado ao criar e ao editar; telefone igual é aceito', async () => {
    const joao = await criarCliente({ nome: 'Mercado do João' });
    const outro = await criarCliente({ telefone: joao.telefone });
    const editar = (nome) => admin.chamar('put', `/clientes/${outro.id}`, { nome, telefone: outro.telefone, versao: 1 });
    for (const nome of ['MERCADO DO JOAO', ' mercado  do joão', 'Mercado do Joa\u0303o']) {
      for (const res of [await admin.chamar('post', '/clientes', { nome, telefone: '10900000052' }), await editar(nome)]) {
        expect([...erroDe(res), res.body.error.message]).toEqual([409, 'NOME_REPETIDO', 'nome', 'Já existe um cliente com este nome.']);
      }
    }
    await admin.chamar('patch', `/clientes/${joao.id}`, { ativo: false });
    expect((await editar('mercado do joao')).body.error.message).toBe('Já existe um cliente desativado com este nome. Reative em vez de criar outro.');
    // O próprio cliente pode corrigir a escrita do nome.
    const res = await admin.chamar('put', `/clientes/${joao.id}`, { nome: 'MERCADO DO JOÃO', telefone: '10900000053', documento: '1', versao: 1 });
    expect(res.body.data.cliente).toEqual({ ...joao, nome: 'MERCADO DO JOÃO', telefone: '10900000053', documento: '1', ativo: false, versao: 2 });
    expect(await buscar(joao)).toEqual(res.body.data.cliente);
  });

  test('dados errados são recusados e nada muda', async () => {
    const cliente = await criarCliente();
    const certo = { nome: novo('Certo'), telefone: '10900000054' };
    const antes = await sql('select * from clientes order by id');
    for (const [dados, ...esperado] of [
      [{ nome: undefined }, 'CAMPO_OBRIGATORIO', 'nome'],
      [{ nome: ' ' }, 'CAMPO_OBRIGATORIO', 'nome'],
      [{ nome: '--' }, 'CAMPO_INVALIDO', 'nome'],
      [{ nome: 'a'.repeat(81) }, 'TEXTO_LONGO', 'nome'],
      [{ telefone: undefined }, 'CAMPO_OBRIGATORIO', 'telefone'],
      [{ telefone: '90000-0054' }, 'TELEFONE_INVALIDO', 'telefone'],
      [{ documento: '1'.repeat(21) }, 'TEXTO_LONGO', 'documento'],
      [{ documento: 'a\nb' }, 'CAMPO_INVALIDO', 'documento'],
      [{ documento: 1 }, 'CAMPO_INVALIDO', 'documento'],
      [{ ativo: false }, 'CAMPO_DESCONHECIDO', undefined],
    ]) {
      expect([dados, ...erroDe(await admin.chamar('post', '/clientes', { ...certo, ...dados }))]).toEqual([dados, 400, ...esperado]);
      const editado = { ...certo, versao: 1, ...dados };
      expect([dados, ...erroDe(await admin.chamar('put', `/clientes/${cliente.id}`, editado))]).toEqual([dados, 400, ...esperado]);
    }
    expect(erroDe(await admin.chamar('put', `/clientes/${cliente.id}`, certo))).toEqual([400, 'CAMPO_OBRIGATORIO', 'versao']);
    expect(await sql('select * from clientes order by id')).toEqual(antes);
  });

  test('id que não existe ou malformado: 404 em todas as rotas', async () => {
    const dados = { nome: novo('X'), telefone: '10900000055' };
    for (const id of ['x', randomUUID()]) {
      for (const [metodo, url, corpo] of [
        ['get', ''], ['put', '', { ...dados, versao: 1 }], ['patch', '', { ativo: false }], ['post', '/enderecos', { descricao: 'Rua' }],
      ]) {
        expect([metodo, ...erroDe(await admin.chamar(metodo, `/clientes/${id}${url}`, corpo))]).toEqual([metodo, 404, 'CLIENTE_NAO_ENCONTRADO', undefined]);
      }
    }
  });

  test('RN52: desativar derruba as pessoas na chamada seguinte, sem mudar sessão, convite nem nota; reativar devolve', async () => {
    const cliente = await criarCliente();
    const { id: enderecoId } = await criarEndereco(cliente);
    await sql("insert into notas (cliente_id, endereco_id, data_entrega) values ($1, $2, '2026-12-30')", [cliente.id, enderecoId]);
    const bia = { nome: 'Bia', telefone: '10900000056', papel: 'cliente', clienteId: cliente.id };
    const aparelho = await sistema.dentro(bia);
    await sistema.convidar({ ...bia, nome: 'Novo', telefone: '10900000057' });
    const fotografar = async () => {
      const tabelas = await Promise.all(['sessoes', 'convites', 'notas'].map((t) => sql(`select * from ${t} order by id`)));
      return tabelas;
    };
    const antes = await fotografar();
    const mudar = async (ativo) => (await admin.chamar('patch', `/clientes/${cliente.id}`, { ativo })).body.data.cliente;
    for (let i = 0; i < 2; i += 1) expect(await mudar(false)).toMatchObject({ ativo: false, versao: 1 });
    // Quem consulta a sessão com o cadastro desativado perde o cookie, então confere por outra rota.
    expect((await sistema.navegador().entrar(bia.telefone, SENHA)).status).toBe(401);
    const cookie = { Cookie: `sessao=${aparelho.cookies.sessao}` };
    const chamar = () => request(sistema.servidor).get('/api/clientes').set({ Host: 'localhost', ...cookie });
    expect((await chamar()).status).toBe(401);
    expect(await fotografar()).toEqual(antes);
    expect(await mudar(true)).toMatchObject({ ativo: true, versao: 1 });
    expect((await chamar()).status).toBe(403);
    expect(await aparelho.quem()).toBe('Bia');
  });
});

describe('endereços', () => {
  test('cria, edita, desativa e reativa; saem em ordem no cliente', async () => {
    const cliente = await criarCliente();
    const b = await criarEndereco(cliente, { descricao: ' Rua B,  1 ', referencia: '' });
    expect(b).toEqual({ id: expect.any(String), descricao: 'Rua B, 1', referencia: null, ativo: true, versao: 1 });
    const a = await criarEndereco(cliente, { descricao: 'Água Fria, 2', referencia: 'Portão azul' });
    const url = `/clientes/${cliente.id}/enderecos/${b.id}`;
    const editado = (await admin.chamar('put', url, { descricao: 'RUA B, 1', referencia: 'Fundos', versao: 1 })).body.data.endereco;
    expect(editado).toEqual({ ...b, descricao: 'RUA B, 1', referencia: 'Fundos', versao: 2 });
    for (const ativo of [false, false, true]) {
      expect((await admin.chamar('patch', url, { ativo })).body.data.endereco).toEqual({ ...editado, ativo });
    }
    expect(await buscar(cliente)).toEqual({ ...cliente, enderecos: [a, editado] });
  });

  test('igual no mesmo cliente é recusado; em outro, aceito', async () => {
    const [cliente, outro] = [await criarCliente(), await criarCliente()];
    const flores = await criarEndereco(cliente, { descricao: 'Rua das Flôres, 120' });
    const { id } = await criarEndereco(cliente);
    const url = `/clientes/${cliente.id}/enderecos`;
    const tentar = async (descricao) => [await admin.chamar('post', url, { descricao }), await admin.chamar('put', `${url}/${id}`, { descricao, versao: 1 })];
    for (const res of await tentar('RUA das  flores, 120')) {
      expect([...erroDe(res), res.body.error.message]).toEqual([409, 'ENDERECO_REPETIDO', 'descricao', 'Este cliente já tem este endereço.']);
    }
    await admin.chamar('patch', `${url}/${flores.id}`, { ativo: false });
    for (const res of await tentar('Rua das Flores, 120')) {
      expect(res.body.error.message).toBe('Este cliente tem este endereço desativado. Reative em vez de criar outro.');
    }
    await criarEndereco(outro, { descricao: 'Rua das Flores, 120' });
  });

  test('pelo id de outro cliente, que não existe ou malformado: 404, e nada muda', async () => {
    const [dono, outro] = [await criarCliente(), await criarCliente()];
    const { id } = await criarEndereco(dono);
    const antes = await sql('select * from enderecos order by id');
    for (const caminho of [`${outro.id}/enderecos/${id}`, `${dono.id}/enderecos/${randomUUID()}`, `${dono.id}/enderecos/x`, `x/enderecos/${id}`]) {
      for (const [metodo, corpo] of [['put', { descricao: 'Tomado', versao: 1 }], ['patch', { ativo: false }], ['patch', { ativo: true }]]) {
        expect([caminho, ...erroDe(await admin.chamar(metodo, `/clientes/${caminho}`, corpo))]).toEqual([caminho, 404, 'ENDERECO_NAO_ENCONTRADO', undefined]);
      }
    }
    expect(await sql('select * from enderecos order by id')).toEqual(antes);
  });

  test('dados errados são recusados', async () => {
    const cliente = await criarCliente();
    const { id } = await criarEndereco(cliente);
    const url = `/clientes/${cliente.id}/enderecos`;
    for (const [dados, ...esperado] of [
      [{ descricao: ' ' }, 'CAMPO_OBRIGATORIO', 'descricao'],
      [{ descricao: '...' }, 'CAMPO_INVALIDO', 'descricao'],
      [{ descricao: 'a'.repeat(161) }, 'TEXTO_LONGO', 'descricao'],
      [{ referencia: 'a'.repeat(121) }, 'TEXTO_LONGO', 'referencia'],
      [{ clienteId: cliente.id }, 'CAMPO_DESCONHECIDO', undefined],
    ]) {
      expect([dados, ...erroDe(await admin.chamar('post', url, { descricao: 'Rua Z', ...dados }))]).toEqual([dados, 400, ...esperado]);
      expect([dados, ...erroDe(await admin.chamar('put', `${url}/${id}`, { descricao: 'Rua Z', versao: 1, ...dados }))]).toEqual([dados, 400, ...esperado]);
    }
  });

  test('desativar ou corrigir o endereço usado em nota não muda a nota', async () => {
    const cliente = await criarCliente();
    const { id } = await criarEndereco(cliente);
    await sql("insert into notas (cliente_id, endereco_id, data_entrega) values ($1, $2, '2026-12-30')", [cliente.id, id]);
    const notas = () => sql('select * from notas where endereco_id = $1', [id]);
    const antes = await notas();
    expect((await admin.chamar('patch', `/clientes/${cliente.id}/enderecos/${id}`, { ativo: false })).status).toBe(200);
    expect((await admin.chamar('put', `/clientes/${cliente.id}/enderecos/${id}`, { descricao: 'Corrigida, 1', versao: 1 })).status).toBe(200);
    expect(await notas()).toEqual(antes);
  });
});

test('dez criações ao mesmo tempo deixam uma só', async () => {
  const cliente = await criarCliente();
  for (const [url, dados, code] of [
    ['/clientes', { nome: novo('Corrida'), telefone: '10900000058' }, 'NOME_REPETIDO'],
    [`/clientes/${cliente.id}/enderecos`, { descricao: 'Rua da Corrida, 1' }, 'ENDERECO_REPETIDO'],
  ]) {
    const respostas = await Promise.all(Array.from({ length: 10 }, () => admin.chamar('post', url, dados)));
    expect(respostas.map((r) => r.status).sort()).toEqual([201, ...Array(9).fill(409)]);
    for (const r of respostas.filter(({ status }) => status === 409)) expect(r.body.error.code).toBe(code);
  }
});

test('duas edições com a mesma versão: uma salva, a outra recebe *_MUDOU', async () => {
  const cliente = await criarCliente();
  const { id } = await criarEndereco(cliente);
  for (const [url, dados, code, resultado] of [
    [`/clientes/${cliente.id}`, (nome) => ({ nome, telefone: '10900000059' }), 'CLIENTE_MUDOU', (d) => d.cliente.nome],
    [`/clientes/${cliente.id}/enderecos/${id}`, (descricao) => ({ descricao }), 'ENDERECO_MUDOU', (d) => d.endereco.descricao],
  ]) {
    const nomes = [novo('Um'), novo('Dois')];
    const respostas = await Promise.all(nomes.map((nome) => admin.chamar('put', url, { ...dados(nome), versao: 1 })));
    expect(respostas.map((r) => r.status).sort()).toEqual([200, 409]);
    const recusada = respostas.find((r) => r.status === 409);
    expect([...erroDe(recusada), recusada.body.error.message]).toEqual([
      409, code, undefined, 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.',
    ]);
    const salvo = resultado(respostas.find((r) => r.status === 200).body.data);
    const atual = await buscar(cliente);
    expect([atual.nome, atual.enderecos[0].descricao]).toContain(salvo);
  }
});

test('só admin usa, nada é apagado, a escrita exige Origin e a leitura passa pelo RLS', async () => {
  const [a, b] = [await criarCliente(), await criarCliente()];
  await criarEndereco(a);
  await criarEndereco(b);
  const pessoa = { nome: 'Caio', telefone: '10900000060', papel: 'cliente', clienteId: a.id };
  const caio = await sistema.dentro(pessoa);
  for (const [quem, status] of [[sistema.navegador(), 401], [caio, 403], [await sistema.dentro(FUNCIONARIO), 403]]) {
    for (const url of ['/clientes', `/clientes/${a.id}`]) expect((await quem.chamar('get', url)).status).toBe(status);
  }
  for (const url of [`/clientes/${a.id}`, `/clientes/${a.id}/enderecos/${randomUUID()}`]) {
    expect(erroDe(await admin.chamar('delete', url))).toEqual([404, 'ROTA_NAO_ENCONTRADA', undefined]);
  }
  const semOrigem = await request(sistema.servidor).post('/api/clientes').set({ Host: 'localhost', Cookie: `sessao=${admin.cookies.sessao}` }).send({ nome: 'X', telefone: '10900000061' });
  expect(erroDe(semOrigem)).toEqual([403, 'ORIGEM_RECUSADA', undefined]);

  // Pelo banco, o cliente A só lê o que é dele.
  const lidos = await lerComo(banco.pool, await sistema.idDe(pessoa.telefone), async (db) => [
    (await db.query('select id from clientes')).rows, (await db.query('select distinct cliente_id as id from enderecos')).rows,
  ]);
  expect(lidos).toEqual([[{ id: a.id }], [{ id: a.id }]]);

  // As leituras rodam como app_leitura: sem a política, nem o admin vê.
  const [{ regra }] = await sql("select pg_get_expr(polqual, polrelid) as regra from pg_policy where polrelid = 'clientes'::regclass");
  await sql('drop policy ler on clientes');
  try {
    expect((await admin.chamar('get', '/clientes')).body.data.clientes).toEqual([]);
    expect((await admin.chamar('get', `/clientes/${a.id}`)).status).toBe(404);
  } finally {
    await sql(`create policy ler on clientes for select using (${regra})`);
  }
});
