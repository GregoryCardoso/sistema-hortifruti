// A pessoa perde o acesso, ou muda de papel, depois de a rota conferir a sessão e antes de a escrita terminar. Banco e disco de verdade.
const { randomUUID } = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, LOCAL, ligar } = require('../../tests/loginApoio');
const { montarJpeg } = require('../lib/jpegDeTeste');

const SOCIO = { nome: 'Sócio', telefone: '10900000009', papel: 'admin' };
const pessoas = {};
const ids = {};
let banco;
let sistema;
let cliente;
let endereco;
let vinculo;
let erros;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco);
  pessoas.admin = await sistema.admin();
  const dados = await sistema.comoCliente('Bia', '10900000011');
  cliente = dados.clienteId;
  await sistema.convidar(dados);
  [{ id: endereco }] = await sql("insert into enderecos (cliente_id, descricao) values ($1, 'Rua 1') returning id", [cliente]);
  await sql("insert into produtos (nome) values ('Tomate')");
  [{ id: vinculo }] = await sql("insert into produto_unidades (produto_id, unidade_id) select p.id, u.id from produtos p, unidades u where u.nome = 'Caixa' returning id");
});
afterAll(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});
beforeEach(async () => {
  await sql("delete from sessoes; truncate notas, lancamentos cascade; update perfis set ativo = true, papel = 'admin' where papel in ('admin', 'funcionario')");
  // Quem já existe entra de novo; na primeira vez, é cadastrado.
  await pessoas.admin.entrar('10900000001');
  for (const [nome, dados] of [['socio', SOCIO], ['ana', FUNCIONARIO]]) {
    if (pessoas[nome]) await pessoas[nome].entrar(dados.telefone);
    else pessoas[nome] = await sistema.dentro(dados);
    ids[nome] = await sistema.idDe(dados.telefone);
  }
  ids.admin = await sistema.idDe('10900000001');
  await sql("update perfis set papel = 'funcionario' where id = $1", [ids.ana]);
  erros = jest.spyOn(console, 'error').mockImplementation(() => {});
});
// Nenhum erro que ninguém previu: um impasse (40P01) apareceria aqui.
afterEach(() => {
  sistema.app.locals.pool = banco.pool;
  sistema.app.locals.fotos = sistema.fotos;
  const inesperados = erros.mock.calls.map(String);
  erros.mockRestore();
  expect(inesperados).toEqual([]);
});

const erroDe = ({ status, body }) => [status, body.error?.code];
const arquivos = () => ['entregas', 'comprovantes'].flatMap((pasta) => {
  const onde = path.join(sistema.pastaDeFotos, pasta);
  return fs.existsSync(onde) ? fs.readdirSync(onde) : [];
});
const pessoaDe = async (id) => (await pessoas.admin.chamar('get', `/perfis/${id}`)).body.data.pessoa;
const desativar = (id) => pessoas.admin.chamar('patch', `/perfis/${id}`, { ativo: false });
async function trocarPapel(id, papel) {
  const { nome, telefone, versao } = await pessoaDe(id);
  return pessoas.admin.chamar('put', `/perfis/${id}`, { nome, telefone, versao, papel });
}

async function criarNota() {
  const [{ id }] = await sql("insert into notas (cliente_id, endereco_id, data_entrega, status) values ($1, $2, (now() at time zone 'America/Sao_Paulo')::date, 'em_rota') returning id", [cliente, endereco]);
  const [{ id: pedido }] = await sql('insert into pedidos (id, nota_id, criado_por) values ($1, $2, $3) returning id', [randomUUID(), id, ids.admin]);
  await sql("insert into pedido_itens (pedido_id, produto_unidade_id, nome, unidade, qtd_pedida, qtd_entregue, preco_unitario) values ($1, $2, 'Tomate', 'Caixa', 2, 2, 75)", [pedido, vinculo]);
  return id;
}
async function criarLancamento() {
  const [{ id: categoriaId }] = await sql("select id from categorias_financeiras where nome = 'Combustível'");
  const res = await pessoas.admin.chamar('post', '/financeiro/lancamentos', { id: randomUUID(), tipo: 'despesa', categoriaId, valorCentavos: 100, data: '2026-01-10' });
  return res.body.data.lancamento.id;
}
const urlDaEntrega = async (nota, quem) => {
  const { marca } = (await pessoas.admin.chamar('get', `/notas/${nota}`)).body.data.nota;
  return `/entregas/${nota}/fotos/${randomUUID()}?${new URLSearchParams({ pessoaId: ids[quem], haSegundos: 0, marca })}`;
};

// Manda metade da foto, espera a rota conferir a sessão, faz `noMeio` e manda o resto.
async function enviarEmDuasPartes(quem, url, noMeio) {
  const foto = montarJpeg({ largura: 1600, depois: Buffer.alloc(1024 * 1024) });
  const metade = foto.length / 2;
  let conferiu;
  const conferida = new Promise((resolve) => (conferiu = resolve));
  sistema.app.locals.pool = {
    connect: () => banco.pool.connect(),
    async query(...args) {
      const res = await banco.pool.query(...args);
      if (/from sessoes/.test(args[0])) conferiu(res.rows.length);
      return res;
    },
  };
  let req;
  const resposta = new Promise((resolve, reject) => {
    req = http.request(
      { port: sistema.servidor.address().port, host: '127.0.0.1', method: 'PUT', path: `/api${url}`, headers: { ...LOCAL, 'Content-Type': 'image/jpeg', 'Content-Length': foto.length, Cookie: `sessao=${pessoas[quem].cookies.sessao}` } },
      async (res) => {
        const partes = [];
        for await (const parte of res) partes.push(parte);
        resolve({ status: res.statusCode, body: JSON.parse(Buffer.concat(partes)) });
      }
    ).on('error', reject);
  });
  req.write(foto.subarray(0, metade));
  expect(await conferida).toBe(1);
  sistema.app.locals.pool = banco.pool;
  expect((await noMeio()).status).toBe(200);
  req.end(foto.subarray(metade));
  return resposta;
}
const nadaDaEntrega = async (nota) => {
  expect(await sql('select status from notas where id = $1', [nota])).toEqual([{ status: 'em_rota' }]);
  expect(await sql('select 1 from nota_fotos union all select 1 from nota_historico')).toEqual([]);
  expect(arquivos()).toEqual([]);
};

test('desativada durante o envio da foto da entrega: 401, e nada fica no banco nem no disco', async () => {
  const nota = await criarNota();
  const res = await enviarEmDuasPartes('ana', await urlDaEntrega(nota, 'ana'), () => desativar(ids.ana));
  expect(erroDe(res)).toEqual([401, 'SEM_SESSAO']);
  await nadaDaEntrega(nota);
});

test('desativada depois de o arquivo ir para o disco: 401, e o arquivo é apagado', async () => {
  const nota = await criarNota();
  const lancamento = await criarLancamento();
  const url = await urlDaEntrega(nota, 'ana');
  for (const [quem, caminho] of [['ana', url], ['socio', `/financeiro/lancamentos/${lancamento}/comprovante`]]) {
    let gravados = 0;
    sistema.app.locals.fotos = {
      ...sistema.fotos,
      async gravar(...args) {
        await sistema.fotos.gravar(...args);
        gravados = arquivos().length;
        await desativar(ids[quem]);
      },
    };
    const res = await pessoas[quem].chamar('put', caminho, montarJpeg(), { 'Content-Type': 'image/jpeg' });
    expect([quem, ...erroDe(res), gravados]).toEqual([quem, 401, 'SEM_SESSAO', 1]);
  }
  await nadaDaEntrega(nota);
  expect(await sql('select comprovante_path from lancamentos')).toEqual([{ comprovante_path: null }]);
});

test('papel trocado no meio: 403 se a rota não aceita o novo; se aceita, 401, porque a troca encerrou a sessão', async () => {
  const lancamento = await criarLancamento();
  const nota = await criarNota();
  const comprovante = await enviarEmDuasPartes('socio', `/financeiro/lancamentos/${lancamento}/comprovante`, () => trocarPapel(ids.socio, 'funcionario'));
  expect(erroDe(comprovante)).toEqual([403, 'SEM_PERMISSAO']);
  const entrega = await enviarEmDuasPartes('ana', await urlDaEntrega(nota, 'ana'), () => trocarPapel(ids.ana, 'admin'));
  expect(erroDe(entrega)).toEqual([401, 'SEM_SESSAO']);
  await nadaDaEntrega(nota);
});

test('sem mudança, a foto em duas partes é aceita', async () => {
  const res = await enviarEmDuasPartes('ana', await urlDaEntrega(await criarNota(), 'ana'), async () => ({ status: 200 }));
  expect(res.status).toBe(201);
  expect(arquivos()).toHaveLength(1);
  fs.rmSync(path.join(sistema.pastaDeFotos, 'entregas'), { recursive: true });
});

// Quantas conexões deste banco esperam uma trava.
async function esperarPresas(quantas) {
  for (let vez = 0; vez < 500; vez += 1) {
    const [{ n }] = await sql("select count(*)::int as n from pg_stat_activity where datname = current_database() and wait_event_type = 'Lock'");
    if (n >= quantas) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`Não chegaram ${quantas} à espera.`);
}

test('a escrita que já começou termina antes de a pessoa ser desativada, e a seguinte é recusada', async () => {
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query('select 1 from clientes for update');
    // O sócio já passou pela conferência e espera o cliente.
    const escrita = pessoas.socio.chamar('patch', `/clientes/${cliente}`, { ativo: true });
    await esperarPresas(1);
    const saida = desativar(ids.socio);
    await esperarPresas(2);
    await db.query('commit');
    expect([(await escrita).status, (await saida).status]).toEqual([200, 200]);
  } finally {
    db.release(true);
  }
  expect(erroDe(await pessoas.socio.chamar('patch', `/clientes/${cliente}`, { ativo: true }))).toEqual([401, 'SEM_SESSAO']);
});

test('sem impasse: o sócio escreve, muda o próprio nome e o horário limite enquanto outro admin troca o telefone dele', async () => {
  const eu = await pessoaDe(ids.socio);
  const [{ versao }] = await sql('select versao from configuracoes');
  const db = await banco.pool.connect();
  try {
    await db.query('begin');
    await db.query('select 1 from clientes for update');
    const res = [pessoas.socio.chamar('patch', `/clientes/${cliente}`, { ativo: true })];
    await esperarPresas(1);
    // Com a trava dos admins, espera a linha do sócio, que a escrita acima segura.
    res.push(pessoas.admin.chamar('put', `/perfis/${eu.id}`, { nome: eu.nome, telefone: '10900000008', versao: eu.versao }));
    await esperarPresas(2);
    // Estas esperam a trava dos admins, sem segurar a linha dele.
    res.push(pessoas.socio.chamar('put', '/configuracoes', { limiteDiasAntes: 1, limiteHora: '17:00', versao }));
    res.push(pessoas.socio.chamar('put', `/perfis/${eu.id}`, { nome: 'Outro nome', telefone: eu.telefone, versao: eu.versao }));
    await esperarPresas(4);
    await db.query('commit');
    expect((await Promise.all(res)).map(erroDe)).toEqual([[200, undefined], [200, undefined], [200, undefined], [409, 'PESSOA_MUDOU']]);
  } finally {
    db.release(true);
    await sql('update perfis set telefone = $2 where id = $1', [eu.id, eu.telefone]);
  }
});

test('sem impasse em rajada: escritas de duas pessoas, com o acesso delas ligado, desligado e mudado', async () => {
  const nota = await criarNota();
  for (let vez = 0; vez < 5; vez += 1) {
    await sql('update perfis set ativo = true');
    await sql("update notas set status = 'confirmada'");
    await pessoas.socio.entrar(SOCIO.telefone);
    await pessoas.ana.entrar(FUNCIONARIO.telefone);
    const res = await Promise.all([
      ...Array.from({ length: 4 }, () => pessoas.socio.chamar('patch', `/clientes/${cliente}`, { ativo: true })),
      ...Array.from({ length: 4 }, () => pessoas.ana.chamar('post', '/entregas/sair', { notas: [nota] })),
      pessoas.socio.chamar('post', `/perfis/${ids.ana}/convite`, {}),
      desativar(ids.ana), desativar(ids.socio),
      pessoas.socio.chamar('patch', `/perfis/${ids.ana}`, { ativo: true }),
      trocarPapel(ids.ana, 'funcionario'),
    ]);
    for (const { status } of res) expect([200, 201, 401, 403, 409]).toContain(status);
  }
});
