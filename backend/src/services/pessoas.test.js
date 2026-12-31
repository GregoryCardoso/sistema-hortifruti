// Pessoas de cliente e da equipe pela API, com banco de verdade. As corridas com login e link ficam no fim.
const { randomUUID } = require('crypto');
const { escrever } = require('../config/transacao');
const perfilModel = require('../models/perfilModel');
const { criarBanco } = require('../../tests/bancoTemporario');
const { ADMIN, FUNCIONARIO, SENHA, ligar, tokenDe } = require('../../tests/loginApoio');

const DIA = 24 * 60 * 60 * 1000;
const MUDOU = 'Este cadastro mudou depois que você abriu. Veja como ficou antes de salvar.';
let banco;
let relogio;
let sistema;
let admin;
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;

beforeAll(async () => {
  banco = await criarBanco();
});
afterAll(() => banco.apagar());
beforeEach(async () => {
  await banco.pool.query('truncate clientes, perfis cascade');
  relogio = { agora: Date.parse('2026-12-26T15:00:00Z') };
  sistema = await ligar(banco, relogio);
  admin = await sistema.admin();
});
afterEach(() => sistema.desligar());

const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const pessoaDe = (res) => {
  expect([res.status, res.body.error]).toEqual([200, undefined]);
  return res.body.data.pessoa;
};
const buscar = async (telefone) => pessoaDe(await admin.chamar('get', `/perfis/${await sistema.idDe(telefone)}`));
const editar = (pessoa, dados, quem = admin) => {
  const { id, nome, telefone, versao } = pessoa;
  return quem.chamar('put', `/perfis/${id}`, { nome, telefone, versao, ...dados });
};
const ligarPessoa = ({ id }, ativo, quem = admin) => quem.chamar('patch', `/perfis/${id}`, { ativo });
const novoLink = ({ id }, quem = admin) => quem.chamar('post', `/perfis/${id}/convite`);
const abrir = (convite) => sistema.navegador().chamar('post', '/convites/abrir', { token: tokenDe(convite) });
const sessoesDe = async ({ id }) =>
  (await sql('select 1 from sessoes where perfil_id = $1 and revogada_em is null and expira_em > $2', [id, new Date(relogio.agora)])).length;
// Outro admin, já dentro.
const SOCIO = { nome: 'Sócio', telefone: '10900000003', papel: 'admin' };

test('cadastrar cria a pessoa e o link juntos; ela aparece na lista e só entra depois de criar a senha', async () => {
  const joao = await sistema.comoCliente('João', '10900000004');
  const outro = await sistema.comoCliente('Maria', '10900000005');
  await sistema.convidar(outro);
  const res = await admin.chamar('post', '/convites', { ...joao, nome: ' João  Paulo ', telefone: '(10) 90000-0004' });
  expect(res.status).toBe(201);
  const ana = (await admin.chamar('post', '/convites', { ...FUNCIONARIO, nome: 'Ágata' })).body.data;
  expect(ana.nome).toBe('Ágata');

  const { pessoas } = (await admin.chamar('get', `/clientes/${joao.clienteId}/pessoas`)).body.data;
  expect(pessoas).toEqual([{
    id: await sistema.idDe(joao.telefone), nome: 'João Paulo', telefone: joao.telefone, papel: 'cliente', clienteId: joao.clienteId, fornecedorId: null,
    ativo: true, versao: 1, temSenha: false, linkAte: '2027-01-02T15:00:00.000Z',
  }]);
  expect(await buscar(joao.telefone)).toEqual(pessoas[0]);
  const equipe = (await admin.chamar('get', '/perfis')).body.data.pessoas;
  expect(equipe.map((p) => [p.nome, p.papel, p.clienteId, p.temSenha])).toEqual([['Ágata', 'funcionario', null, false], ['Tio', 'admin', null, true]]);

  const aparelho = sistema.navegador();
  expect(erroDe(await aparelho.entrar(joao.telefone))).toEqual([401, 'LOGIN_INVALIDO', undefined]);
  expect((await aparelho.usar(res.body.data)).status).toBe(200);
  expect(await aparelho.quem()).toBe('João Paulo');
});

test('se o link falha, a pessoa também não é criada', async () => {
  await sql("alter table convites add constraint falha check (nome <> 'Ana') not valid");
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect((await admin.chamar('post', '/convites', FUNCIONARIO)).status).toBe(500);
  } finally {
    log.mockRestore();
    await sql('alter table convites drop constraint falha');
  }
  expect(await sistema.idDe(FUNCIONARIO.telefone)).toBeUndefined();
});

test('telefone já usado: diz de quem é, no campo, ao cadastrar e ao editar', async () => {
  const joao = await sistema.comoCliente('João', '10900000004');
  await sistema.convidar(joao);
  await sistema.convidar(FUNCIONARIO);
  await sistema.convidar({ ...FUNCIONARIO, nome: 'Beto', telefone: '10900000006' });
  const beto = await buscar('10900000006');
  const tentar = async (telefone) => {
    const respostas = [await admin.chamar('post', '/convites', { ...joao, telefone }), await editar(beto, { telefone })];
    for (const res of respostas) expect(erroDe(res)).toEqual([409, 'TELEFONE_JA_CADASTRADO', 'telefone']);
    expect(respostas[0].body.error.message).toBe(respostas[1].body.error.message);
    return respostas[0].body.error.message;
  };
  expect(await tentar('+55 (10) 90000-0002')).toBe('Este telefone já é de Ana, da equipe.');
  expect(await tentar('10 90000 0004')).toBe('Este telefone já é de João, do cliente Loja de João.');
  await ligarPessoa(await buscar(joao.telefone), false);
  expect(await tentar('010900000004')).toBe('Este telefone já é de João, do cliente Loja de João. A pessoa está desativada.');
  expect(await buscar(beto.telefone)).toEqual(beto);
});

test('dez cadastros ao mesmo tempo com o mesmo telefone criam uma pessoa só', async () => {
  const joao = await sistema.comoCliente('João', '10900000004');
  const respostas = await Promise.all(Array.from({ length: 10 }, (_, i) => admin.chamar('post', '/convites', i % 2 ? joao : { ...FUNCIONARIO, telefone: joao.telefone })));
  expect(respostas.map((r) => r.status).sort()).toEqual([201, ...Array(9).fill(409)]);
  for (const r of respostas.filter(({ status }) => status === 409)) expect(r.body.error.code).toBe('TELEFONE_JA_CADASTRADO');
  expect(await sql("select count(*)::int as n from convites where telefone = '10900000004'")).toEqual([{ n: 1 }]);
});

test('dados errados, id que não existe e versão antiga são recusados, e nada muda', async () => {
  const joao = await sistema.comoCliente('João', '10900000004');
  await sistema.convidar(joao);
  await sistema.convidar(FUNCIONARIO);
  const [ana, pessoa] = [await buscar(FUNCIONARIO.telefone), await buscar(joao.telefone)];
  const foto = () => sql("select 'p' t, to_jsonb(p) l from perfis p union all select 'c', to_jsonb(c) from convites c union all select 's', to_jsonb(s) from sessoes s order by 1, 2");
  const antes = await foto();
  for (const [quem, dados, ...esperado] of [
    [ana, { nome: ' ' }, 400, 'CAMPO_OBRIGATORIO', 'nome'],
    [ana, { nome: '--' }, 400, 'CAMPO_INVALIDO', 'nome'],
    [ana, { nome: 'a'.repeat(61) }, 400, 'TEXTO_LONGO', 'nome'],
    [ana, { telefone: '90000-0002' }, 400, 'TELEFONE_INVALIDO', 'telefone'],
    [ana, { papel: 'cliente' }, 400, 'CAMPO_INVALIDO', 'papel'],
    [ana, { papel: 'dono' }, 400, 'CAMPO_INVALIDO', 'papel'],
    [pessoa, { papel: 'cliente' }, 400, 'CAMPO_INVALIDO', 'papel'],
    [pessoa, { papel: 'admin' }, 400, 'CAMPO_INVALIDO', 'papel'],
    [ana, { clienteId: joao.clienteId }, 400, 'CAMPO_DESCONHECIDO', undefined],
    [ana, { ativo: false }, 400, 'CAMPO_DESCONHECIDO', undefined],
    [ana, { versao: undefined }, 400, 'CAMPO_OBRIGATORIO', 'versao'],
    [ana, { versao: 2 }, 409, 'PESSOA_MUDOU', undefined],
  ]) {
    expect([dados, ...erroDe(await editar(quem, dados))]).toEqual([dados, ...esperado]);
  }
  expect((await editar(ana, { versao: 2 })).body.error.message).toBe(MUDOU);
  for (const nome of ['--', 'a'.repeat(61)]) {
    expect((await admin.chamar('post', '/convites', { nome, telefone: '10900000009', papel: 'admin' })).body.error.field).toBe('nome');
  }
  for (const id of ['x', randomUUID()]) {
    for (const res of [
      await admin.chamar('get', `/perfis/${id}`), await editar({ ...ana, id }), await ligarPessoa({ id }, false), await novoLink({ id }),
    ]) {
      expect(erroDe(res)).toEqual([404, 'PERFIL_NAO_ENCONTRADO', undefined]);
    }
    expect(erroDe(await admin.chamar('get', `/clientes/${id}/pessoas`))).toEqual([404, 'CLIENTE_NAO_ENCONTRADO', undefined]);
  }
  expect(await foto()).toEqual(antes);
});

test('mudar só o nome não derruba ninguém nem o link; duas edições com a mesma versão: uma só vale', async () => {
  const ana = await sistema.dentro(FUNCIONARIO);
  await sistema.convidar({ ...FUNCIONARIO, nome: 'Beto', telefone: '10900000006' });
  const beto = await buscar('10900000006');
  expect(pessoaDe(await editar(beto, { nome: 'Roberto' }))).toEqual({ ...beto, nome: 'Roberto', versao: 2 });
  const atual = await buscar(FUNCIONARIO.telefone);
  // Mandar o mesmo papel e o mesmo telefone, com outra escrita, não é mudança.
  const respostas = await Promise.all(['Ana Um', 'Ana Dois'].map((nome) => editar(atual, { nome, telefone: '(10) 90000-0002', papel: 'funcionario' })));
  expect(respostas.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(respostas.find((r) => r.status === 409).body.error).toEqual({ code: 'PESSOA_MUDOU', message: MUDOU });
  expect(await ana.quem()).toMatch(/^Ana (Um|Dois)$/);
});

test('mudar o telefone: link e sessões caem, o número novo entra com a mesma senha, e o antigo fica livre', async () => {
  const aparelho = await sistema.dentro(FUNCIONARIO);
  const ana = await buscar(FUNCIONARIO.telefone);
  const link = (await novoLink(ana)).body.data;
  await aparelho.entrar(FUNCIONARIO.telefone);
  const nova = pessoaDe(await editar(ana, { telefone: '10900000007' }));
  expect(nova).toEqual({ ...ana, telefone: '10900000007', versao: 2, temSenha: true, linkAte: null });
  expect(await aparelho.quem()).toBeNull();
  expect(erroDe(await abrir(link))).toEqual([410, 'CONVITE_INVALIDO', undefined]);
  expect((await sistema.navegador().entrar(FUNCIONARIO.telefone)).status).toBe(401);
  expect((await sistema.navegador().entrar('10900000007')).status).toBe(200);

  // Quem ganha o número antigo não é afetado pelo link antigo.
  const outra = await sistema.convidar({ ...FUNCIONARIO, nome: 'Bia' });
  expect(erroDe(await sistema.navegador().usar(link))).toEqual([410, 'CONVITE_INVALIDO', undefined]);
  expect((await buscar(FUNCIONARIO.telefone)).temSenha).toBe(false);
  expect((await abrir(outra)).body.data.nome).toBe('Bia');
});

test('desativar corta link e sessões, e reativar não os devolve; a senha continua', async () => {
  const aparelho = await sistema.dentro(FUNCIONARIO);
  const ana = await buscar(FUNCIONARIO.telefone);
  const link = (await novoLink(ana)).body.data;
  await aparelho.entrar(FUNCIONARIO.telefone);
  for (let i = 0; i < 2; i += 1) expect(pessoaDe(await ligarPessoa(ana, false))).toEqual({ ...ana, ativo: false, linkAte: null });
  expect(erroDe(await aparelho.chamar('get', '/clientes'))).toEqual([401, 'SEM_SESSAO', undefined]);
  expect((await aparelho.entrar(ana.telefone)).status).toBe(401);
  expect(erroDe(await novoLink(ana))).toEqual([409, 'PERFIL_INATIVO', undefined]);
  expect(pessoaDe(await ligarPessoa(ana, true))).toEqual({ ...ana, linkAte: null });
  expect(await sessoesDe(ana)).toBe(0);
  expect((await abrir(link)).status).toBe(410);
  expect((await sistema.navegador().entrar(ana.telefone)).status).toBe(200);
});

test('trocar o papel encerra as sessões, e ao entrar de novo vale o papel novo, nos dois sentidos', async () => {
  const aparelho = await sistema.dentro(FUNCIONARIO);
  for (const [papel, status] of [['admin', 200], ['funcionario', 403]]) {
    const link = (await novoLink(await buscar(FUNCIONARIO.telefone))).body.data;
    await aparelho.entrar(FUNCIONARIO.telefone);
    expect(pessoaDe(await editar(await buscar(FUNCIONARIO.telefone), { papel }))).toMatchObject({ papel, linkAte: null });
    expect((await abrir(link)).status).toBe(410);
    expect(await aparelho.quem()).toBeNull();
    await aparelho.entrar(FUNCIONARIO.telefone);
    expect((await aparelho.chamar('get', '/perfis')).status).toBe(status);
  }
});

test('a própria conta: não desativa, não muda o papel nem gera link; muda nome e telefone e continua dentro só neste aparelho', async () => {
  const eu = await buscar(ADMIN.telefone);
  const maiuscula = { ...eu, id: eu.id.toUpperCase() };
  for (const alvo of [eu, maiuscula]) {
    for (const [res, acao] of [
      [await ligarPessoa(alvo, false), 'desativar o próprio acesso'],
      [await editar(alvo, { papel: 'funcionario' }), 'mudar o próprio papel'],
      [await novoLink(alvo), 'gerar um link para você mesmo'],
    ]) {
      expect([res.status, res.body.error]).toEqual([409, { code: 'PROPRIO_ACESSO', message: `Você não pode ${acao}. Peça a outro administrador.` }]);
    }
  }
  expect(await buscar(ADMIN.telefone)).toEqual(eu);
  expect((await ligarPessoa(eu, true)).status).toBe(200);
  const outro = sistema.navegador();
  await outro.entrar(ADMIN.telefone);
  const ana = await sistema.dentro(FUNCIONARIO);
  // Só o nome não tira ninguém.
  expect(pessoaDe(await editar(eu, { nome: 'Tiozão' })).versao).toBe(2);
  expect(await outro.quem()).toBe('Tiozão');
  eu.versao = 2;
  maiuscula.versao = 2;
  expect(pessoaDe(await editar(maiuscula, { nome: 'Titio', telefone: '10900000008', papel: 'admin' }))).toEqual({ ...eu, nome: 'Titio', telefone: '10900000008', versao: 3 });
  expect(await admin.quem()).toBe('Titio');
  expect((await outro.chamar('get', '/perfis')).status).toBe(401);
  expect(await ana.quem()).toBe('Ana');
  expect((await sistema.navegador().entrar(ADMIN.telefone)).status).toBe(401);
  expect((await sistema.navegador().entrar('10900000008')).status).toBe(200);
});

test('temSenha e linkAte em cada situação do link', async () => {
  const situacao = async () => {
    const { temSenha, linkAte } = await buscar(FUNCIONARIO.telefone);
    const [naLista] = (await admin.chamar('get', '/perfis')).body.data.pessoas;
    expect([naLista.nome, naLista.temSenha, naLista.linkAte]).toEqual(['Ana', temSenha, linkAte]);
    return [temSenha, linkAte];
  };
  await sistema.convidar();
  expect(await situacao()).toEqual([false, '2027-01-02T15:00:00.000Z']);
  relogio.agora += DIA;
  const segundo = (await novoLink(await buscar(FUNCIONARIO.telefone))).body.data;
  expect(await situacao()).toEqual([false, '2027-01-03T15:00:00.000Z']);
  relogio.agora += 7 * DIA - 1;
  expect(await situacao()).toEqual([false, segundo.expiraEm]);
  relogio.agora += 1;
  expect(await situacao()).toEqual([false, null]);
  const terceiro = (await novoLink(await buscar(FUNCIONARIO.telefone))).body.data;
  await sistema.navegador().usar(terceiro);
  expect(await situacao()).toEqual([true, null]);
  const quarto = (await novoLink(await buscar(FUNCIONARIO.telefone))).body.data;
  expect(await situacao()).toEqual([true, quarto.expiraEm]);
});

test('só o admin usa, as leituras passam pelo RLS, nada é apagado e nenhuma resposta traz hash ou token', async () => {
  const joao = await sistema.comoCliente('João', '10900000004');
  const aparelhos = [[sistema.navegador(), 401], [await sistema.dentro(joao), 403], [await sistema.dentro(FUNCIONARIO), 403]];
  const ana = await buscar(FUNCIONARIO.telefone);
  await novoLink(ana);
  for (const [quem, status] of aparelhos.slice(0, 2)) {
    for (const url of ['/perfis', `/perfis/${ana.id}`, `/clientes/${joao.clienteId}/pessoas`]) expect((await quem.chamar('get', url)).status).toBe(status);
    expect((await editar(ana, { nome: 'X' }, quem)).status).toBe(status);
    expect((await ligarPessoa(ana, false, quem)).status).toBe(status);
  }
  expect(erroDe(await admin.chamar('delete', `/perfis/${ana.id}`))).toEqual([404, 'ROTA_NAO_ENCONTRADA', undefined]);

  const respostas = [
    await admin.chamar('get', '/perfis'), await admin.chamar('get', `/perfis/${ana.id}`), await admin.chamar('get', `/clientes/${joao.clienteId}/pessoas`),
    await editar(ana, { nome: 'Aninha' }), await ligarPessoa(ana, false),
  ];
  const segredos = (await sql('select senha_hash h from credenciais union all select token_hash from convites union all select token_hash from sessoes')).map(({ h }) => h);
  expect(segredos.length).toBeGreaterThan(5);
  for (const res of respostas) {
    expect(res.status).toBe(200);
    const texto = JSON.stringify(res.body);
    for (const segredo of segredos) expect(texto).not.toContain(segredo);
    expect(texto).not.toMatch(/hash|token|caminho|convite\/#/i);
  }

  const [{ regra }] = await sql("select pg_get_expr(polqual, polrelid) as regra from pg_policy where polrelid = 'perfis'::regclass");
  await sql('drop policy ler on perfis');
  try {
    expect((await admin.chamar('get', '/perfis')).body.data.pessoas).toEqual([]);
    expect((await admin.chamar('get', `/perfis/${ana.id}`)).status).toBe(404);
    expect((await admin.chamar('get', `/clientes/${joao.clienteId}/pessoas`)).body.data.pessoas).toEqual([]);
  } finally {
    await sql(`create policy ler on perfis for select using (${regra})`);
  }
});

describe('ao mesmo tempo', () => {
  // Quantos estão esperando uma trava nossa neste banco.
  async function esperarFila(quantos) {
    const limite = Date.now() + 5000;
    while (Date.now() < limite) {
      const [{ n }] = await sql(
        `select count(*)::int as n from pg_locks where locktype = 'advisory' and not granted
         and database = (select oid from pg_database where datname = current_database())`
      );
      if (n >= quantos) return;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    throw new Error(`Não chegaram ${quantos} à fila da trava.`);
  }

  test('dois admins se desativando ou se rebaixando: um continua, e o outro recebe 403', async () => {
    for (const tirar of [(quem, alvo) => ligarPessoa(alvo, false, quem), (quem, alvo) => editar(alvo, { papel: 'funcionario' }, quem)]) {
      await sql('truncate clientes, perfis cascade');
      const [tio, socio] = [await sistema.admin(), await sistema.dentro(SOCIO)];
      admin = tio;
      const [pTio, pSocio] = [await buscar(ADMIN.telefone), await buscar(SOCIO.telefone)];
      let respostas;
      await escrever(banco.pool, async (db) => {
        await perfilModel.travarAdmins(db);
        respostas = [tirar(tio, pSocio), tirar(socio, pTio)].map((r) => r.then((res) => res));
        // Os dois já passaram pela conferência de papel da rota.
        await esperarFila(2);
      });
      expect((await Promise.all(respostas)).map(erroDe).sort()).toEqual([[200, undefined, undefined], [403, 'SEM_PERMISSAO', undefined]]);
      expect(await sql("select count(*)::int as n from perfis where papel = 'admin' and ativo")).toEqual([{ n: 1 }]);
    }
  });

  // Quem mexe em pessoa ou gera link espera primeiro por esta trava, e só o primeiro da fila chega ao telefone.
  const esperandoAdmins = async () =>
    (await sql(
      `select 1 from pg_locks where locktype = 'advisory' and not granted and objid = 20261229 and objsubid = 1
       and database = (select oid from pg_database where datname = current_database())`
    )).length;

  test('gerar link enquanto o telefone vai e volta: sem travar um ao outro, e o link sai para o telefone atual', async () => {
    await sistema.dentro(FUNCIONARIO);
    const id = await sistema.idDe(FUNCIONARIO.telefone);
    // O outro número vem antes na ordem das travas: a ida e a volta passam pelas duas ordens.
    const outro = '10900000000';
    for (const linkPrimeiro of [true, false]) {
      for (const para of [outro, FUNCIONARIO.telefone]) {
        const antes = pessoaDe(await admin.chamar('get', `/perfis/${id}`));
        const pedidos = { link: () => novoLink(antes), edicao: () => editar(antes, { telefone: para }) };
        const feitos = {};
        // Alguém entrando segura o telefone atual, e os dois chegam durante a espera.
        await escrever(banco.pool, async (db) => {
          await perfilModel.travarTelefone(db, antes.telefone);
          for (const [vez, nome] of (linkPrimeiro ? ['link', 'edicao'] : ['edicao', 'link']).entries()) {
            feitos[nome] = pedidos[nome]().then((res) => res);
            await esperarFila(vez + 1);
          }
          expect(await esperandoAdmins()).toBe(1);
        });
        const [link, edicao] = [await feitos.link, await feitos.edicao];
        expect([link.status, edicao.status]).toEqual([201, 200]);
        // O link de antes da mudança cai com ela; o de depois já sai para o número novo.
        expect(link.body.data.telefone).toBe(linkPrimeiro ? antes.telefone : para);
        expect((await abrir(link.body.data)).status).toBe(linkPrimeiro ? 410 : 200);
        const depois = pessoaDe(await admin.chamar('get', `/perfis/${id}`));
        expect([depois.telefone, depois.linkAte]).toEqual([para, linkPrimeiro ? null : link.body.data.expiraEm]);
        expect(await sessoesDe({ id })).toBe(0);
      }
    }
  });

  test.each([['desativado', 'ativo = false'], ['rebaixado', "papel = 'funcionario'"]])(
    'admin %s enquanto a chamada dele espera: 403 ao cadastrar e ao gerar link, e nada muda',
    async (_nome, mudanca) => {
      await sistema.dentro(FUNCIONARIO);
      const ana = await buscar(FUNCIONARIO.telefone);
      const cumplice = { nome: 'Cúmplice', telefone: '10900000009', papel: 'admin' };
      const socio = await sistema.dentro(SOCIO);
      for (const [telefone, chamar] of [
        [cumplice.telefone, () => socio.chamar('post', '/convites', cumplice)],
        [ana.telefone, () => novoLink(ana, socio)],
      ]) {
        await sql("update perfis set ativo = true, papel = 'admin' where telefone = $1", [SOCIO.telefone]);
        let resposta;
        await escrever(banco.pool, async (db) => {
          await perfilModel.travarAdmins(db);
          await perfilModel.travarTelefone(db, telefone);
          // Já passou pela conferência de papel da rota.
          resposta = chamar().then((res) => res);
          await esperarFila(1);
          await db.query(`update perfis set ${mudanca} where telefone = $1`, [SOCIO.telefone]);
        });
        const res = await resposta;
        expect(erroDe(res)).toEqual([403, 'SEM_PERMISSAO', undefined]);
        expect(res.body.data).toBeUndefined();
      }
      expect(await sistema.idDe(cumplice.telefone)).toBeUndefined();
      expect(await sessoesDe(ana)).toBe(1);
      expect((await buscar(ana.telefone)).linkAte).toBeNull();
      expect(await sql('select 1 from convites where usado_em is null')).toEqual([]);
    }
  );

  test.each([
    ['muda o telefone', (pessoa) => editar(pessoa, { telefone: '10900000007' })],
    ['desativa', (pessoa) => ligarPessoa(pessoa, false)],
    ['troca o papel', (pessoa) => editar(pessoa, { papel: 'admin' })],
  ])('usar o link, entrar e gerar link enquanto o admin %s: nada indevido sobra, e nenhuma chamada dá 500', async (_nome, mexer) => {
    const socio = await sistema.dentro(SOCIO);
    for (let vez = 0; vez < 6; vez += 1) {
      const telefone = `1090000010${vez}`;
      await sistema.dentro({ ...FUNCIONARIO, telefone });
      const pessoa = await buscar(telefone);
      const link = (await novoLink(pessoa)).body.data;
      const aparelhos = Array.from({ length: 4 }, () => sistema.navegador());
      const [usou, entrou, entrou2, gerou, mexeu] = await Promise.all([
        aparelhos[0].usar(link, SENHA), aparelhos[1].entrar(telefone), aparelhos[2].entrar(telefone), novoLink(pessoa, socio),
        // Em momentos diferentes a cada vez, para cair antes, no meio e depois do cálculo da senha.
        new Promise((resolve) => setTimeout(resolve, vez * 25)).then(() => mexer(pessoa)),
      ]);
      expect(mexeu.status).toBe(200);
      expect([200, 410]).toContain(usou.status);
      for (const { status } of [entrou, entrou2]) expect([200, 401]).toContain(status);
      expect([201, 409]).toContain(gerou.status);
      // Só o que veio depois da mudança pode valer: com o telefone trocado, nada; com o papel trocado, login e link novos.
      const depois = mexeu.body.data.pessoa;
      const atual = pessoaDe(await admin.chamar('get', `/perfis/${pessoa.id}`));
      const trocouPapel = depois.papel !== pessoa.papel;
      expect((await abrir(link)).status).toBe(410);
      if (gerou.status === 201) {
        const vale = (await abrir(gerou.body.data)).status === 200;
        expect(vale).toBe(gerou.body.data.telefone === depois.telefone && gerou.body.data.papel === depois.papel && depois.ativo && atual.linkAte !== null);
      }
      if (!trocouPapel) expect(await sessoesDe(pessoa)).toBe(0);
      for (const aparelho of aparelhos) {
        const res = await aparelho.chamar('get', '/perfis');
        expect(trocouPapel ? [200, 401] : [401]).toContain(res.status);
      }
      if (depois.telefone !== telefone) {
        await sql("update perfis set telefone = $2 where id = $1", [pessoa.id, `1090000020${vez}`]);
      }
    }
  }, 60000);
});
