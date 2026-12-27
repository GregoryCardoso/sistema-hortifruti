// Fatia 0.3 pela API e direto no banco: critérios 12 a 19, sobre convites, permissões e origem. No fim, a RN52, da 0.4. O que acesso.test.js já prova não se repete aqui.
const request = require('supertest');
const { lerComo } = require('../src/config/transacao');
const { criarBanco } = require('./bancoTemporario');
const { ADMIN, FUNCIONARIO, SENHA, ligar, tokenDe } = require('./loginApoio');

const DIA = 24 * 60 * 60 * 1000;
let banco;
let relogio;
let sistema;
beforeAll(async () => {
  banco = await criarBanco();
});
afterAll(() => banco.apagar());
beforeEach(async () => {
  await banco.pool.query('truncate clientes, perfis cascade');
  relogio = { agora: Date.parse('2026-12-26T15:00:00Z') };
  sistema = await ligar(banco, relogio);
});
afterEach(() => sistema.desligar());

const codigo = (res) => [res.status, res.body.error?.code];
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
const novoLinkPara = async (quem, telefone) => quem.chamar('post', `/perfis/${await sistema.idDe(telefone)}/convite`);

test('12: os três papéis recebem o papel e o cliente do convite, e o banco mostra a cada um só o que pode', async () => {
  const admin = await sistema.admin();
  const [joao, maria] = [await sistema.comoCliente('João', '10900000004'), await sistema.comoCliente('Maria', '10900000005')];
  const socio = { nome: 'Sócio', telefone: '10900000006', papel: 'admin' };
  const vistos = {};
  for (const pessoa of [FUNCIONARIO, joao, maria, socio]) {
    const gerado = await admin.chamar('post', '/convites', pessoa);
    expect(gerado.status).toBe(201);
    const aparelho = sistema.navegador();
    const { usuario } = (await aparelho.usar(gerado.body.data)).body.data;
    expect(usuario).toEqual({ id: await sistema.idDe(pessoa.telefone), nome: pessoa.nome, papel: pessoa.papel });
    vistos[pessoa.nome] = await lerComo(banco.pool, usuario.id, async (db) =>
      (await db.query('select nome from clientes order by nome')).rows.map((c) => c.nome)
    );
    expect((await aparelho.chamar('post', '/convites', {})).status).toBe(pessoa.papel === 'admin' ? 400 : 403);
  }
  const todos = ['Loja de João', 'Loja de Maria'];
  expect(vistos).toEqual({ Ana: todos, João: ['Loja de João'], Maria: ['Loja de Maria'], Sócio: todos });
});

test('12: ninguém escolhe papel, cliente ou autor pelo corpo do envio', async () => {
  const admin = await sistema.admin();
  const convite = await sistema.convidar();
  const token = tokenDe(convite);
  for (const extra of [{ papel: 'admin' }, { clienteId: 'x' }, { nome: 'Outro' }, { telefone: '1' }]) {
    expect(codigo(await sistema.navegador().chamar('post', '/convites/usar', { token, senha: SENHA, ...extra }))).toEqual([400, 'CAMPO_DESCONHECIDO']);
  }
  for (const extra of [{ criadoPor: 'x' }, { criado_por: 'x' }, { expiraEm: '2999-01-01' }]) {
    expect(codigo(await admin.chamar('post', '/convites', { ...FUNCIONARIO, telefone: '10900000008', ...extra }))).toEqual([400, 'CAMPO_DESCONHECIDO']);
  }
  expect((await sistema.navegador().usar(convite)).body.data.usuario.papel).toBe('funcionario');
});

test('13: seis usos ao mesmo tempo criam um acesso só', async () => {
  await sistema.admin();
  const convite = await sistema.convidar(await sistema.comoCliente('João', '10900000004'));
  const aparelhos = Array.from({ length: 6 }, () => sistema.navegador());
  const respostas = await Promise.all(aparelhos.map((a, i) => a.usar(convite, `senha do celular ${i}`)));
  expect(respostas.map(codigo).sort()).toEqual([[200, undefined], ...Array(5).fill([410, 'CONVITE_USADO'])]);
  const vencedor = respostas.findIndex((r) => r.status === 200);
  expect(await sql(`select count(*)::int as perfis, (select count(*)::int from credenciais) as senhas, (select count(*)::int from sessoes) as sessoes
    from perfis where papel = 'cliente'`)).toEqual([{ perfis: 1, senhas: 2, sessoes: 2 }]);
  expect((await sistema.navegador().entrar('10900000004', `senha do celular ${vencedor}`)).status).toBe(200);
  expect((await sistema.navegador().entrar('10900000004', `senha do celular ${(vencedor + 1) % 6}`)).status).toBe(401);
});

test('14: vale até o último instante dos 7 dias', async () => {
  await sistema.admin();
  const convite = await sistema.convidar();
  const abrir = () => sistema.navegador().chamar('post', '/convites/abrir', { token: tokenDe(convite) });
  relogio.agora += 7 * DIA - 1;
  for (let i = 0; i < 3; i += 1) expect((await abrir()).status).toBe(200);
  relogio.agora += 1;
  expect(codigo(await abrir())).toEqual([410, 'CONVITE_INVALIDO']);
  relogio.agora -= 1;
  expect((await sistema.navegador().usar(convite)).status).toBe(200);
});

test('15: vários links novos ao mesmo tempo para a mesma pessoa deixam só um válido', async () => {
  const admin = await sistema.admin();
  await sistema.dentro(FUNCIONARIO);
  const links = await Promise.all(Array.from({ length: 5 }, () => novoLinkPara(admin, FUNCIONARIO.telefone)));
  expect(links.map((r) => r.status)).toEqual(Array(5).fill(201));
  const abertos = await Promise.all(links.map((l) => admin.chamar('post', '/convites/abrir', { token: tokenDe(l.body.data) })));
  expect(abertos.filter((r) => r.status === 200)).toHaveLength(1);
});

test('16: telefone que passou a ser de pessoa de outro cliente, ou de ninguém: recusa e não muda nada', async () => {
  await sistema.admin();
  const [joao, maria] = [await sistema.comoCliente('João', '10900000004'), await sistema.comoCliente('Maria', '10900000005')];
  const convite = await sistema.convidar(joao);
  await sql('update perfis set cliente_id = $2 where telefone = $1', [joao.telefone, maria.clienteId]);
  const foto = () => sql('select to_jsonb(p) p, (select count(*) from credenciais) c, (select count(*) from convites where usado_em is not null) u from perfis p order by p.id');
  const antes = await foto();
  expect(codigo(await sistema.navegador().usar(convite))).toEqual([410, 'CONVITE_INVALIDO']);
  expect(await foto()).toEqual(antes);
  await sql('delete from perfis where telefone = $1', [joao.telefone]);
  const semPessoa = await foto();
  for (const caminho of ['abrir', 'usar']) {
    const corpo = { token: tokenDe(convite), ...(caminho === 'usar' && { senha: SENHA }) };
    expect(codigo(await sistema.navegador().chamar('post', `/convites/${caminho}`, corpo))).toEqual([410, 'CONVITE_INVALIDO']);
  }
  expect(await foto()).toEqual(semPessoa);
});

test('17: novo link para quem nunca teve senha', async () => {
  const admin = await sistema.admin();
  await sql("insert into perfis (nome, telefone, papel) values ('Ana', $1, 'funcionario')", [FUNCIONARIO.telefone]);
  const res = await novoLinkPara(admin, FUNCIONARIO.telefone);
  expect(res.body.data).toEqual({
    nome: 'Ana', telefone: FUNCIONARIO.telefone, papel: 'funcionario', expiraEm: '2027-01-02T15:00:00.000Z', caminho: expect.stringMatching(/^\/convite\/#[\w-]{43}$/),
  });
  expect((await admin.chamar('post', '/convites/abrir', { token: tokenDe(res.body.data) })).body.data.trocaDeSenha).toBe(false);
  const ana = sistema.navegador();
  await ana.usar(res.body.data);
  expect(await ana.quem()).toBe('Ana');
});

test('17: novo link encerra as sessões de todos os aparelhos, e só dessa pessoa', async () => {
  const admin = await sistema.admin();
  const um = await sistema.dentro(FUNCIONARIO);
  const dois = sistema.navegador();
  await dois.entrar(FUNCIONARIO.telefone);
  await novoLinkPara(admin, FUNCIONARIO.telefone);
  for (const aparelho of [um, dois]) expect(codigo(await aparelho.chamar('post', '/convites', {}))).toEqual([401, 'SEM_SESSAO']);
  expect(await admin.quem()).toBe('Tio');
});

test('18: só o admin gera, quem recusa não grava, e o autor é o admin da sessão', async () => {
  const admin = await sistema.admin();
  const cliente = await sistema.comoCliente('João', '10900000004');
  const pessoas = [[sistema.navegador(), 401], [await sistema.dentro(FUNCIONARIO), 403], [await sistema.dentro(cliente), 403]];
  const adminId = await sistema.idDe(ADMIN.telefone);
  const contar = async () => (await sql('select count(*)::int as n from convites'))[0].n;
  const antes = await contar();
  const novo = { nome: 'Intruso', telefone: '10900000007', papel: 'admin' };
  for (const [aparelho, status] of pessoas) {
    expect((await aparelho.chamar('post', '/convites', novo)).status).toBe(status);
    expect((await aparelho.chamar('post', `/perfis/${adminId}/convite`)).status).toBe(status);
  }
  expect(await contar()).toBe(antes);
  expect(await admin.quem()).toBe('Tio');
  expect((await admin.chamar('post', '/convites', novo)).status).toBe(201);
  expect(await sql("select criado_por from convites where nome = 'Intruso'")).toEqual([{ criado_por: adminId }]);
});

test('19: sem Origin, com "null" ou de outro endereço, nenhuma das seis escritas acontece', async () => {
  const admin = await sistema.admin();
  await sistema.dentro(FUNCIONARIO);
  const convite = await sistema.convidar({ ...FUNCIONARIO, telefone: '10900000003' });
  const id = await sistema.idDe(FUNCIONARIO.telefone);
  const foto = () => sql("select 'c' t, to_jsonb(c) l from convites c union all select 's', to_jsonb(s) from sessoes s union all select 'p', to_jsonb(p) from perfis p order by 1, 2");
  const antes = await foto();
  const escritas = [
    ['post', '/sessao', { telefone: ADMIN.telefone, senha: SENHA }],
    ['delete', '/sessao'],
    ['post', '/convites/abrir', { token: tokenDe(convite) }],
    ['post', '/convites/usar', { token: tokenDe(convite), senha: SENHA }],
    ['post', '/convites', { ...FUNCIONARIO, telefone: '10900000008' }],
    ['post', `/perfis/${id}/convite`],
  ];
  for (const Origin of [undefined, 'null', 'http://localhost.exemplo', 'http://localhost:9999', 'https://localhost']) {
    for (const [metodo, url, corpo] of escritas) {
      const req = request(sistema.servidor)[metodo](`/api${url}`).set({ Host: 'localhost', Cookie: `sessao=${admin.cookies.sessao}` });
      if (Origin) req.set('Origin', Origin);
      const res = await (corpo ? req.send(corpo) : req);
      expect([url, Origin, ...codigo(res)]).toEqual([url, Origin, 403, 'ORIGEM_RECUSADA']);
      expect(res.headers).not.toHaveProperty('set-cookie');
    }
  }
  expect(await foto()).toEqual(antes);
});

describe('RN52: cliente desativado', () => {
  const ligarCliente = ({ clienteId }, ativo) => sql('update clientes set ativo = $2 where id = $1', [clienteId, ativo]);
  const abrir = (convite) => sistema.navegador().chamar('post', '/convites/abrir', { token: tokenDe(convite) });
  // Tudo que o acesso grava.
  const foto = () => sql(`select 'c' t, to_jsonb(c) l from convites c union all select 's', to_jsonb(s) from sessoes s
    union all select 'p', to_jsonb(p) from perfis p union all select 'k', to_jsonb(k) from credenciais k order by 1, 2`);
  let admin;
  let joao;
  let maria;
  beforeEach(async () => {
    admin = await sistema.admin();
    joao = await sistema.comoCliente('João', '10900000004');
    maria = await sistema.comoCliente('Maria', '10900000005');
  });

  test('derruba na chamada seguinte também nas rotas com permissão e no banco, em todos os aparelhos, e só desse cliente', async () => {
    const deJoao = [await sistema.dentro(joao), await sistema.dentro({ ...joao, nome: 'Rita', telefone: '10900000006' }), sistema.navegador()];
    await deJoao[2].entrar(joao.telefone);
    const outros = [await sistema.dentro(maria), await sistema.dentro(FUNCIONARIO), admin];
    const tentar = (aparelho) => aparelho.chamar('post', '/convites', {});
    const clientesLidos = async (telefone) =>
      (await lerComo(banco.pool, await sistema.idDe(telefone), (db) => db.query('select nome from clientes'))).rowCount;
    expect((await Promise.all(deJoao.map(tentar))).map((r) => r.status)).toEqual([403, 403, 403]);

    await ligarCliente(joao, false);
    expect((await Promise.all(deJoao.map(tentar))).map(codigo)).toEqual(Array(3).fill([401, 'SEM_SESSAO']));
    expect((await Promise.all(outros.map(tentar))).map((r) => r.status)).toEqual([403, 403, 400]);
    expect(await Promise.all([joao, maria, FUNCIONARIO].map((p) => clientesLidos(p.telefone)))).toEqual([0, 1, 2]);

    await ligarCliente(joao, true);
    expect((await Promise.all(deJoao.map(tentar))).map((r) => r.status)).toEqual([403, 403, 403]);
    expect(await clientesLidos(joao.telefone)).toBe(1);
  });

  test('desativado, nada é gravado: nem ao consultar, entrar, abrir e usar links, nem ao gerar', async () => {
    const aparelho = await sistema.dentro(joao);
    const senhaNova = (await novoLinkPara(admin, joao.telefone)).body.data;
    await aparelho.entrar(joao.telefone);
    const pessoaNova = await sistema.convidar({ ...joao, nome: 'Novo', telefone: '10900000007' });
    await ligarCliente(joao, false);
    // Dois dias depois, a consulta renovaria a sessão de quem pode entrar.
    relogio.agora += 2 * DIA;
    const antes = await foto();

    for (const convite of [senhaNova, pessoaNova]) {
      expect(codigo(await abrir(convite))).toEqual([410, 'CONVITE_INVALIDO']);
      const usos = await Promise.all(Array.from({ length: 3 }, () => sistema.navegador().usar(convite)));
      expect(usos.map(codigo)).toEqual(Array(3).fill([410, 'CONVITE_INVALIDO']));
    }
    expect(codigo(await admin.chamar('post', '/convites', { ...joao, telefone: '10900000008' }))).toEqual([409, 'CLIENTE_INATIVO']);
    expect(codigo(await novoLinkPara(admin, joao.telefone))).toEqual([409, 'PERFIL_INATIVO']);
    const certa = await sistema.navegador().entrar(joao.telefone);
    const errada = await sistema.navegador().entrar(joao.telefone, 'senha errada');
    expect([certa.status, certa.body]).toEqual([401, errada.body]);
    expect(await aparelho.quem()).toBeNull();
    // O aparelho perdeu o cookie: depois de reativar, entra de novo com a mesma senha.
    expect(aparelho.cookies.sessao).toBeUndefined();
    expect(await foto()).toEqual(antes);

    await ligarCliente(joao, true);
    expect(await aparelho.quem()).toBeNull();
    expect((await aparelho.entrar(joao.telefone)).status).toBe(200);
    expect((await abrir(senhaNova)).body.data.trocaDeSenha).toBe(true);
    expect((await sistema.navegador().usar(pessoaNova)).status).toBe(200);
  });

  test('o prazo do convite e da sessão continua correndo com o cliente desativado', async () => {
    const aparelho = await sistema.dentro(joao);
    const convite = await sistema.convidar({ ...joao, nome: 'Novo', telefone: '10900000007' });
    await ligarCliente(joao, false);
    relogio.agora += 7 * DIA;
    await ligarCliente(joao, true);
    expect(codigo(await abrir(convite))).toEqual([410, 'CONVITE_INVALIDO']);
    await ligarCliente(joao, false);
    relogio.agora += 23 * DIA;
    await ligarCliente(joao, true);
    expect(codigo(await aparelho.chamar('post', '/convites', {}))).toEqual([401, 'SEM_SESSAO']);
  });

  test('convite de outro cliente e da equipe continua valendo', async () => {
    const convites = [await sistema.convidar(maria), await sistema.convidar(FUNCIONARIO)];
    await ligarCliente(joao, false);
    for (const convite of convites) expect((await sistema.navegador().usar(convite)).status).toBe(200);
    expect((await admin.chamar('post', '/convites', { ...maria, telefone: '10900000009' })).status).toBe(201);
  });

  test('desativado enquanto várias pessoas entram e usam o link: nenhuma sessão vale, e reativar devolve', async () => {
    await sistema.dentro(joao);
    const convite = await sistema.convidar({ ...joao, nome: 'Novo', telefone: '10900000007' });
    const aparelhos = Array.from({ length: 5 }, () => sistema.navegador());
    const trabalhos = aparelhos.map((a, i) => (i === 0 ? a.usar(convite) : a.entrar(joao.telefone)));
    await ligarCliente(joao, false);
    for (const res of await Promise.all(trabalhos)) expect([200, 401, 410]).toContain(res.status);
    for (const aparelho of aparelhos) expect(codigo(await aparelho.chamar('post', '/convites', {}))).toEqual([401, 'SEM_SESSAO']);
    await ligarCliente(joao, true);
    expect((await sistema.navegador().entrar(joao.telefone)).status).toBe(200);
  });
});
