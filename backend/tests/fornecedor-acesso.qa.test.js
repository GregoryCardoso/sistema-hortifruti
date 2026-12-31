// Etapa 1.13a, critérios 6 a 10, e 1.13b, 8 a 14: a pessoa do fornecedor com senha e sessão de verdade. As três primeiras são postas direto no banco.
const { randomUUID } = require('crypto');
const { escrever, lerComo } = require('../src/config/transacao');
const { ROTAS } = require('../src/routes');
const { criarLinkDoPerfil } = require('../src/services/conviteService');
const { criarBanco } = require('./bancoTemporario');
const { FUNCIONARIO, SENHA, ligar, tokenDe } = require('./loginApoio');

const ZE = '10900000010';
const RITA = '10900000011';
const BIA = '10900000012';

let banco;
let sistema;
let admin;
const fornecedores = {};
const ids = {};
const aparelhos = {};
const sql = async (texto, valores) => (await banco.pool.query(texto, valores)).rows;
const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
const ligarFornecedor = (nome, ativo) => sql('update fornecedores set ativo = $2 where id = $1', [fornecedores[nome], ativo]);
const linkPara = async (telefone) =>
  escrever(banco.pool, async (db) => criarLinkDoPerfil(db, { perfilId: ids[telefone], criadoPor: await sistema.idDe('10900000001'), now: () => new Date() }));
const abrir = (link) => sistema.navegador().chamar('post', '/convites/abrir', { token: tokenDe(link) });
// Tudo que o acesso grava.
const foto = () => sql(`select 'c' t, to_jsonb(c) l from convites c union all select 's', to_jsonb(s) from sessoes s
  union all select 'p', to_jsonb(p) from perfis p union all select 'k', to_jsonb(k) from credenciais k order by 1, 2`);

beforeEach(async () => {
  banco = await criarBanco();
  sistema = await ligar(banco);
  admin = await sistema.admin();
  for (const nome of ['João', 'Pedro']) fornecedores[nome] = (await sql('insert into fornecedores (nome) values ($1) returning id', [nome]))[0].id;
  for (const [nome, telefone, dele] of [['Zé', ZE, 'João'], ['Rita', RITA, 'João'], ['Bia', BIA, 'Pedro']]) {
    ids[telefone] = (await sql("insert into perfis (nome, telefone, papel, fornecedor_id) values ($1, $2, 'fornecedor', $3) returning id", [nome, telefone, fornecedores[dele]]))[0].id;
    aparelhos[telefone] = sistema.navegador();
    expect((await aparelhos[telefone].usar(await linkPara(telefone))).status).toBe(200);
  }
});
afterEach(async () => {
  await sistema?.desligar();
  await banco?.apagar();
});

test('6: com sessão de verdade, 403 em toda rota protegida menos a dele, sem gravar nada, e pelo banco só o próprio perfil', async () => {
  expect((await aparelhos[ZE].chamar('get', '/sessao')).body.data.usuario).toEqual({ id: ids[ZE], nome: 'Zé', papel: 'fornecedor' });
  const tabelas = (await sql("select relname as nome from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v') and has_table_privilege('app_leitura', oid, 'select') order by 1")).map(({ nome }) => nome);
  const antes = await foto();
  let conferidas = 0;
  for (const [caminho, router] of ROTAS) {
    for (const { route } of router.stack) {
      if (route.stack[0].handle.acesso === 'publica') continue;
      for (const metodo of new Set(route.stack.map(({ method }) => method))) {
        const url = `${caminho}${route.path}`.replace(/:\w+/g, ids[ZE]).replace(/\/$/, '');
        if (url === '/minhas-entregas') continue;
        const res = await aparelhos[ZE].chamar(metodo, url);
        expect([metodo, url, ...erroDe(res)]).toEqual([metodo, url, 403, 'SEM_PERMISSAO', undefined]);
        conferidas += 1;
      }
    }
  }
  expect(conferidas).toBeGreaterThan(90);
  expect(await foto()).toEqual(antes);

  expect(tabelas.length).toBeGreaterThan(25);
  const lidas = await lerComo(banco.pool, ids[ZE], async (db) => {
    const linhas = {};
    for (const t of tabelas) linhas[t] = (await db.query(`select * from ${t}`)).rows;
    return linhas;
  });
  expect(Object.keys(lidas).filter((t) => lidas[t].length > 0)).toEqual(['perfis']);
  expect(lidas.perfis.map(({ id }) => id)).toEqual([ids[ZE]]);
});

test('7: desativar o fornecedor derruba na chamada seguinte as pessoas dele, sem gravar nada, e reativar devolve', async () => {
  const link = await linkPara(RITA);
  // Só para consultar quem entrou: com a sessão recusada, a consulta apaga o cookie deste aparelho.
  const outro = sistema.navegador();
  await outro.entrar(ZE);
  expect(await outro.quem()).toBe('Zé');
  const tentar = async (telefone) => erroDe(await aparelhos[telefone].chamar('get', '/coleta')).slice(0, 2);
  expect(await tentar(ZE)).toEqual([403, 'SEM_PERMISSAO']);
  await ligarFornecedor('João', false);
  const antes = await foto();
  expect(await tentar(ZE)).toEqual([401, 'SEM_SESSAO']);
  expect(await outro.quem()).toBeNull();
  expect(await tentar(BIA)).toEqual([403, 'SEM_PERMISSAO']);
  const recusado = await sistema.navegador().entrar(ZE);
  expect([recusado.status, recusado.body.error.message]).toEqual([401, 'Telefone ou senha errados.']);
  expect(erroDe(await abrir(link))).toEqual([410, 'CONVITE_INVALIDO', undefined]);
  expect(erroDe(await sistema.navegador().usar(link))).toEqual([410, 'CONVITE_INVALIDO', undefined]);
  expect(erroDe(await admin.chamar('post', `/perfis/${ids[ZE]}/convite`))).toEqual([409, 'PERFIL_INATIVO', undefined]);
  expect(await foto()).toEqual(antes);

  await ligarFornecedor('João', true);
  expect(await tentar(ZE)).toEqual([403, 'SEM_PERMISSAO']);
  expect((await sistema.navegador().entrar(ZE)).status).toBe(200);
  expect((await abrir(link)).body.data).toEqual({ nome: 'Rita', telefone: RITA, trocaDeSenha: true });
  expect((await sistema.navegador().usar(link, `${SENHA} nova`)).status).toBe(200);
});

test('7: o link é de um fornecedor só: se a pessoa passar a ser de outro, ele não vale', async () => {
  const link = await linkPara(ZE);
  await sql('update perfis set fornecedor_id = $2 where id = $1', [ids[ZE], fornecedores.Pedro]);
  expect(erroDe(await abrir(link))).toEqual([410, 'CONVITE_INVALIDO', undefined]);
});

test('8 e 13: convite com papel e vínculo trocados, ou para fornecedor desativado, é recusado sem gravar nada', async () => {
  const loja = (await sistema.comoCliente('Bar', '10900000030')).clienteId;
  const antes = await foto();
  const novo = { nome: 'Novo', telefone: '10900000020', papel: 'fornecedor' };
  const enviar = async (quem, corpo) => erroDe(await quem.chamar('post', '/convites', corpo));
  const fornecedorId = fornecedores['João'];
  for (const [dados, ...erro] of [
    [{}, 400, 'CAMPO_OBRIGATORIO', 'fornecedorId'],
    [{ clienteId: loja }, 400, 'CAMPO_INVALIDO', 'clienteId'],
    [{ fornecedorId, clienteId: loja }, 400, 'CAMPO_INVALIDO', 'clienteId'],
    [{ fornecedorId: 'x' }, 400, 'CAMPO_INVALIDO', 'fornecedorId'],
    [{ fornecedorId, papel: 'funcionario' }, 400, 'CAMPO_INVALIDO', 'fornecedorId'],
    [{ fornecedorId, papel: 'admin' }, 400, 'CAMPO_INVALIDO', 'fornecedorId'],
    [{ fornecedorId, papel: 'cliente', clienteId: loja }, 400, 'CAMPO_INVALIDO', 'fornecedorId'],
    [{ fornecedorId: loja }, 404, 'FORNECEDOR_NAO_ENCONTRADO', undefined],
  ]) expect([dados, ...(await enviar(admin, { ...novo, ...dados }))]).toEqual([dados, ...erro]);
  await ligarFornecedor('João', false);
  expect(await enviar(admin, { ...novo, fornecedorId })).toEqual([409, 'FORNECEDOR_INATIVO', undefined]);
  await ligarFornecedor('João', true);
  const funcionario = await sistema.dentro(FUNCIONARIO);
  const comFuncionario = await foto();
  for (const quem of [aparelhos[ZE], funcionario]) {
    expect(await enviar(quem, { ...novo, fornecedorId })).toEqual([403, 'SEM_PERMISSAO', undefined]);
    expect(erroDe(await quem.chamar('get', `/fornecedores/${fornecedorId}/pessoas`))).toEqual([403, 'SEM_PERMISSAO', undefined]);
    expect(erroDe(await quem.chamar('post', `/perfis/${ids[BIA]}/convite`))).toEqual([403, 'SEM_PERMISSAO', undefined]);
  }
  expect(erroDe(await sistema.navegador().chamar('get', `/fornecedores/${fornecedorId}/pessoas`))).toEqual([401, 'SEM_SESSAO', undefined]);
  expect(await foto()).toEqual(comFuncionario);
  expect(comFuncionario.filter(({ t }) => t === 'p')).toHaveLength(antes.filter(({ t }) => t === 'p').length + 1);
});

test('9, 11 e 12: o admin cadastra pela API, a pessoa cria a senha e entra; desativar, novo link e telefone novo seguem a RN54', async () => {
  const fornecedorId = fornecedores['João'];
  const dadosDe = (res) => res.body.data;
  const convidado = await admin.chamar('post', '/convites', { nome: 'Léo', telefone: '10900000020', papel: 'fornecedor', fornecedorId });
  expect(convidado.status).toBe(201);
  expect(dadosDe(await abrir(dadosDe(convidado)))).toEqual({ nome: 'Léo', telefone: '10900000020', trocaDeSenha: false });
  const leo = sistema.navegador();
  expect(dadosDe(await leo.usar(dadosDe(convidado))).usuario).toEqual({ id: await sistema.idDe('10900000020'), nome: 'Léo', papel: 'fornecedor' });
  const minhas = async (aparelho) => aparelho.chamar('get', '/minhas-entregas');
  expect(dadosDe(await minhas(leo))).toEqual(dadosDe(await minhas(aparelhos[ZE])));

  const { pessoas } = dadosDe(await admin.chamar('get', `/fornecedores/${fornecedorId}/pessoas`));
  expect(pessoas.map((p) => [p.nome, p.papel, p.fornecedorId, p.clienteId, p.temSenha])).toEqual(['Léo', 'Rita', 'Zé'].map((nome) => [nome, 'fornecedor', fornecedorId, null, true]));
  for (const id of ['x', ids[ZE]]) expect(erroDe(await admin.chamar('get', `/fornecedores/${id}/pessoas`))).toEqual([404, 'FORNECEDOR_NAO_ENCONTRADO', undefined]);
  const [pessoa] = pessoas;

  // Desativar o cadastro não mexe na conta, e o dono ainda paga.
  await admin.chamar('patch', `/fornecedores/${fornecedorId}`, { ativo: false });
  expect(erroDe(await minhas(leo))).toEqual([401, 'SEM_SESSAO', undefined]);
  expect((await admin.chamar('post', `/fornecedores/${fornecedorId}/pagamentos`, { id: randomUUID(), valorCentavos: 500, metodo: 'pix', pagoEm: '2026-01-05' })).status).toBe(201);
  await admin.chamar('patch', `/fornecedores/${fornecedorId}`, { ativo: true });
  expect(dadosDe(await minhas(leo))).toMatchObject({ recebidoCentavos: 500, aReceberCentavos: -500 });

  // Telefone novo encerra a sessão; a senha é a mesma.
  const { nome, versao } = pessoa;
  expect((await admin.chamar('put', `/perfis/${pessoa.id}`, { nome, versao, telefone: '10900000021' })).status).toBe(200);
  expect((await minhas(leo)).status).toBe(401);
  expect((await leo.entrar('10900000021')).status).toBe(200);
  // Link novo também, e só ele vale.
  const link = dadosDe(await admin.chamar('post', `/perfis/${pessoa.id}/convite`));
  expect((await minhas(leo)).status).toBe(401);
  expect((await leo.usar(link, `${SENHA} nova`)).status).toBe(200);
  // Desativar a pessoa não toca nas outras.
  await admin.chamar('patch', `/perfis/${pessoa.id}`, { ativo: false });
  expect((await minhas(leo)).status).toBe(401);
  expect((await minhas(aparelhos[ZE])).status).toBe(200);
});

test('9: não aparece em Equipe, ninguém entra nem sai do papel fornecedor, e o telefone repetido diz de quem é', async () => {
  await sistema.convidar(FUNCIONARIO);
  const { pessoas } = (await admin.chamar('get', '/perfis')).body.data;
  expect(pessoas.map(({ nome }) => nome)).toEqual(['Ana', 'Tio']);
  const ana = pessoas[0];
  const ze = (await admin.chamar('get', `/perfis/${ids[ZE]}`)).body.data.pessoa;
  const antes = await foto();
  const editar = ({ id, nome, telefone, versao }, dados) => admin.chamar('put', `/perfis/${id}`, { nome, telefone, versao, ...dados });
  for (const papel of ['admin', 'funcionario', 'cliente', 'fornecedor']) expect([papel, ...erroDe(await editar(ze, { papel }))]).toEqual([papel, 400, 'CAMPO_INVALIDO', 'papel']);
  expect(erroDe(await editar(ana, { papel: 'fornecedor' }))).toEqual([400, 'CAMPO_INVALIDO', 'papel']);
  for (const res of [await editar(ana, { telefone: ZE }), await admin.chamar('post', '/convites', { ...FUNCIONARIO, telefone: ZE })]) {
    expect(erroDe(res)).toEqual([409, 'TELEFONE_JA_CADASTRADO', 'telefone']);
    expect(res.body.error.message).toBe('Este telefone já é de Zé, do fornecedor João.');
  }
  expect(await foto()).toEqual(antes);
});
