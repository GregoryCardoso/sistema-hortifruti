// Unidades, produtos e fotos pela API, com banco de verdade e pasta de fotos temporária.
const { randomUUID } = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { criarFotosLocais } = require('../lib/fotosLocais');
const { bloco, montarJpeg } = require('../lib/jpegDeTeste');
const { criarBanco } = require('../../tests/bancoTemporario');
const { FUNCIONARIO, LOCAL, ligar } = require('../../tests/loginApoio');

let banco;
let sistema;
let admin;
let pasta;
let log;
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
beforeEach(async () => {
  await banco.pool.query('truncate produtos cascade; delete from unidades');
  pasta = fs.mkdtempSync(path.join(os.tmpdir(), 'fotos '));
  sistema.app.locals.fotos = criarFotosLocais(pasta);
  sistema.app.locals.pool = banco.pool;
  log = jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  log.mockRestore();
  fs.rmSync(pasta, { recursive: true, force: true });
});

const erroDe = ({ status, body }) => [status, body.error?.code, body.error?.field];
async function criarUnidade(nome) {
  const res = await admin.chamar('post', '/unidades', { nome });
  expect(res.status).toBe(201);
  return res.body.data.unidade;
}
const item = (unidade, principal = false, conteudo) => ({ unidadeId: unidade.id, principal, ...(conteudo && { conteudo }) });
const corpo = (unidades, dados) => ({ nome: 'Tomate', disponivel: true, unidades, ...dados });
async function criarProduto(unidades, dados) {
  const res = await admin.chamar('post', '/produtos', corpo(unidades, dados));
  expect(res.status).toBe(201);
  return res.body.data.produto;
}
const buscar = async (id) => (await admin.chamar('get', `/produtos/${id}`)).body.data.produto;
const arquivos = () => (fs.existsSync(path.join(pasta, 'produtos')) ? fs.readdirSync(path.join(pasta, 'produtos')) : []);
const enviarFoto = (id, bytes, tipo = 'image/jpeg') => {
  const req = request(sistema.servidor).put(`/api/produtos/${id}/foto`).set({ ...LOCAL, 'Content-Type': tipo, Cookie: `sessao=${admin.cookies.sessao}` });
  return req.serialize((x) => x).send(bytes);
};
const urlDa = (produto) => produto.fotoUrl.replace(/^\/api/, '');

describe('unidades', () => {
  test('cria, renomeia, desativa e reativa; a lista sai em ordem', async () => {
    const saco = await criarUnidade(' Saco  grande ');
    expect(saco).toEqual({ id: expect.any(String), nome: 'Saco grande', ativo: true, aceitaFracao: false });
    await criarUnidade('Água');
    await criarUnidade('Bandeja');
    const mudar = async (dados) => (await admin.chamar('patch', `/unidades/${saco.id}`, dados)).body.data.unidade;
    expect(await mudar({ nome: 'saco GRANDE' })).toMatchObject({ nome: 'saco GRANDE' });
    expect(await mudar({ ativo: false })).toMatchObject({ nome: 'saco GRANDE', ativo: false });
    expect(await mudar({ ativo: false })).toMatchObject({ ativo: false });
    expect(await mudar({ nome: 'Saco', ativo: true })).toMatchObject({ nome: 'Saco', ativo: true });
    const { unidades } = (await admin.chamar('get', '/unidades')).body.data;
    expect(unidades.map((u) => u.nome)).toEqual(['Água', 'Bandeja', 'Saco']);
    expect(erroDe(await admin.chamar('delete', `/unidades/${saco.id}`))).toEqual([404, 'ROTA_NAO_ENCONTRADA', undefined]);
  });

  test('RN57: a marca de quantidade quebrada só é lida: não entra pela API e fica ao renomear, desativar e reativar', async () => {
    const [{ id }] = await sql("insert into unidades (nome, aceita_fracao) values ('Kg', true) returning id");
    expect(erroDe(await admin.chamar('post', '/unidades', { nome: 'Grama', aceitaFracao: true }))).toEqual([400, 'CAMPO_DESCONHECIDO', undefined]);
    expect(erroDe(await admin.chamar('patch', `/unidades/${id}`, { aceitaFracao: false }))).toEqual([400, 'CAMPO_DESCONHECIDO', undefined]);
    for (const dados of [{ nome: 'Quilo' }, { ativo: false }, { ativo: true }]) {
      expect((await admin.chamar('patch', `/unidades/${id}`, dados)).body.data.unidade).toMatchObject({ aceitaFracao: true });
    }
    expect((await admin.chamar('get', '/unidades')).body.data.unidades).toEqual([{ id, nome: 'Quilo', ativo: true, aceitaFracao: true }]);
  });

  test('recusa nome repetido, inválido, corpo vazio e id que não existe', async () => {
    const caixa = await criarUnidade('Caixa');
    for (const nome of ['caixa', 'CAIXA', 'Cáixa', '  Caixa  ', 'Caixa']) {
      const res = await admin.chamar('post', '/unidades', { nome });
      expect([...erroDe(res), res.body.error.message]).toEqual([409, 'NOME_REPETIDO', 'nome', 'Já existe uma unidade com este nome.']);
    }
    await admin.chamar('patch', `/unidades/${caixa.id}`, { ativo: false });
    const outra = await criarUnidade('Kg');
    const res = await admin.chamar('patch', `/unidades/${outra.id}`, { nome: 'caixa' });
    expect(res.body.error.message).toBe('Já existe uma unidade desativada com este nome. Reative em vez de criar outra.');
    expect(erroDe(await admin.chamar('post', '/unidades', { nome: 'a'.repeat(31) }))).toEqual([400, 'TEXTO_LONGO', 'nome']);
    expect(erroDe(await admin.chamar('patch', `/unidades/${outra.id}`, {}))).toEqual([400, 'CAMPO_OBRIGATORIO', 'nome']);
    for (const id of ['x', randomUUID()]) {
      expect(erroDe(await admin.chamar('patch', `/unidades/${id}`, { nome: 'Z' }))).toEqual([404, 'UNIDADE_NAO_ENCONTRADA', undefined]);
    }
  });

  test('em uso por produto ativo não é desativada, e a mensagem diz quais', async () => {
    const [caixa, kg] = [await criarUnidade('Caixa'), await criarUnidade('Kg')];
    const desativar = async () => (await admin.chamar('patch', `/unidades/${caixa.id}`, { ativo: false })).body;
    const mensagens = [];
    const produtos = [];
    for (const nome of ['Rúcula', 'Alface', 'Tomate', 'Uva']) {
      produtos.push(await criarProduto([item(kg, true), item(caixa)], { nome }));
      mensagens.push((await desativar()).error.message);
    }
    expect(mensagens).toEqual([
      'Rúcula usa esta unidade. Troque a unidade dele antes de desativar.',
      'Alface e Rúcula usam esta unidade. Troque a unidade deles antes de desativar.',
      'Alface, Rúcula e mais 1 produto usam esta unidade. Troque a unidade deles antes de desativar.',
      'Alface, Rúcula e mais 2 produtos usam esta unidade. Troque a unidade deles antes de desativar.',
    ]);
    for (const { id } of produtos.slice(1)) await admin.chamar('patch', `/produtos/${id}`, { ativo: false });
    // Este só deixa de usar a caixa.
    await admin.chamar('put', `/produtos/${produtos[0].id}`, corpo([item(kg, true)], { nome: 'Rúcula', versao: 1 }));
    expect((await desativar()).data.unidade.ativo).toBe(false);

    const reativar = await admin.chamar('patch', `/produtos/${produtos[1].id}`, { ativo: true });
    expect([...erroDe(reativar), reativar.body.error.message]).toEqual([
      409, 'UNIDADE_INATIVA', 'unidades', 'A unidade Caixa está desativada. Escolha outra ou reative a unidade.',
    ]);
  });
});

test('dez criações ao mesmo tempo deixam uma só', async () => {
  const kg = await criarUnidade('Kg');
  for (const [url, dados] of [['/unidades', { nome: 'Caixa' }], ['/produtos', corpo([item(kg, true)])]]) {
    const respostas = await Promise.all(Array.from({ length: 10 }, () => admin.chamar('post', url, dados)));
    expect(respostas.map((r) => r.status).sort()).toEqual([201, ...Array(9).fill(409)]);
    for (const r of respostas.filter(({ status }) => status === 409)) expect(r.body.error.code).toBe('NOME_REPETIDO');
  }
});

describe('produtos', () => {
  test('cria, lista e busca, com a principal primeiro e sem mostrar o caminho da foto', async () => {
    const [caixa, kg] = [await criarUnidade('Caixa'), await criarUnidade('Kg')];
    const produto = await criarProduto([item(caixa, false, ' 20  kg '), item(kg, true)], { categoria: '', disponivel: false });
    expect(produto).toEqual({
      id: expect.any(String), nome: 'Tomate', categoria: null, fotoUrl: null, disponivel: false, ativo: true, versao: 1,
      unidades: [
        { unidadeId: kg.id, nome: 'Kg', conteudo: null, principal: true, ativa: true },
        { unidadeId: caixa.id, nome: 'Caixa', conteudo: '20 kg', principal: false, ativa: true },
      ],
    });
    expect(await buscar(produto.id)).toEqual(produto);
    expect((await admin.chamar('get', '/produtos')).body.data.produtos).toEqual([produto]);
    for (const id of ['x', randomUUID()]) expect(erroDe(await admin.chamar('get', `/produtos/${id}`))).toEqual([404, 'PRODUTO_NAO_ENCONTRADO', undefined]);
  });

  test('dados errados são recusados e nada muda', async () => {
    const [caixa, kg] = [await criarUnidade('Caixa'), await criarUnidade('Kg')];
    const produto = await criarProduto([item(kg, true)]);
    await criarProduto([item(kg, true)], { nome: 'Uva' });
    await admin.chamar('patch', `/unidades/${caixa.id}`, { ativo: false });
    const casos = [
      [{ nome: ' ' }, 400, 'CAMPO_OBRIGATORIO', 'nome'],
      [{ nome: 'a'.repeat(81) }, 400, 'TEXTO_LONGO', 'nome'],
      [{ nome: 'uvá' }, 409, 'NOME_REPETIDO', 'nome'],
      [{ categoria: 'a\nb' }, 400, 'CAMPO_INVALIDO', 'categoria'],
      [{ categoria: 'a'.repeat(41) }, 400, 'TEXTO_LONGO', 'categoria'],
      [{ disponivel: 'sim' }, 400, 'CAMPO_INVALIDO', 'disponivel'],
      [{ preco: '1' }, 400, 'CAMPO_DESCONHECIDO', undefined],
      [{ unidades: [] }, 400, 'SEM_UNIDADE', 'unidades'],
      [{ unidades: [item(kg, true), { ...item(kg), unidadeId: kg.id.toUpperCase() }] }, 400, 'UNIDADE_REPETIDA', 'unidades'],
      [{ unidades: [item(kg)] }, 400, 'PRINCIPAL_INVALIDA', 'unidades'],
      [{ unidades: [item(kg, true), item(caixa, true)] }, 400, 'PRINCIPAL_INVALIDA', 'unidades'],
      [{ unidades: [item({ id: randomUUID() }, true)] }, 400, 'CAMPO_INVALIDO', 'unidades'],
      [{ unidades: [item({ id: 'x' }, true)] }, 400, 'CAMPO_INVALIDO', 'unidades'],
      [{ unidades: [item(kg, true, 'a'.repeat(31))] }, 400, 'TEXTO_LONGO', 'unidades'],
      [{ unidades: [item(caixa, true)] }, 409, 'UNIDADE_INATIVA', 'unidades'],
    ];
    const antes = await sql('select * from produtos p join produto_unidades v on v.produto_id = p.id order by p.id');
    for (const [dados, ...esperado] of casos) {
      const novo = { ...corpo([item(kg, true)], { nome: 'Novo' }), ...dados };
      expect([dados, ...erroDe(await admin.chamar('post', '/produtos', novo))]).toEqual([dados, ...esperado]);
      const editado = { ...corpo([item(kg, true)], { versao: 1 }), ...dados };
      expect([dados, ...erroDe(await admin.chamar('put', `/produtos/${produto.id}`, editado))]).toEqual([dados, ...esperado]);
    }
    expect(await sql('select * from produtos p join produto_unidades v on v.produto_id = p.id order by p.id')).toEqual(antes);
  });

  test('trocar a principal, tirar e pôr de volta mantém o vínculo e os preços', async () => {
    const [caixa, kg] = [await criarUnidade('Caixa'), await criarUnidade('Kg')];
    const { id } = await criarProduto([item(caixa, true, '20 kg'), item(kg)]);
    const vinculos = () => sql('select id, unidade_id, principal, ativo from produto_unidades order by id');
    const antes = await vinculos();
    await sql("insert into precos (produto_unidade_id, valor, definido_por) select v.id, 5, p.id from produto_unidades v, perfis p where p.papel = 'admin'");
    const salvar = async (unidades, versao) => {
      const res = await admin.chamar('put', `/produtos/${id}`, corpo(unidades, { versao }));
      expect([res.status, res.body.data.produto.versao]).toEqual([200, versao + 1]);
      return res.body.data.produto.unidades.map((u) => [u.nome, u.conteudo, u.principal]);
    };
    expect(await salvar([item(caixa, false, '20 kg'), item(kg, true)], 1)).toEqual([['Kg', null, true], ['Caixa', '20 kg', false]]);
    expect(await salvar([item(kg, true)], 2)).toEqual([['Kg', null, true]]);
    expect((await vinculos()).find((v) => v.unidade_id === caixa.id)).toMatchObject({ ativo: false, principal: false });
    await salvar([item(kg), item(caixa, true)], 3);
    expect(await vinculos()).toEqual(antes);
    expect((await sql('select 1 from precos')).length).toBe(2);
  });

  test('duas edições com a mesma versão: uma salva, a outra recebe PRODUTO_MUDOU', async () => {
    const kg = await criarUnidade('Kg');
    const { id } = await criarProduto([item(kg, true)]);
    const editar = (nome) => admin.chamar('put', `/produtos/${id}`, corpo([item(kg, true)], { nome, versao: 1 }));
    const respostas = await Promise.all([editar('Um'), editar('Dois')]);
    expect(respostas.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(respostas.find((r) => r.status === 409).body.error.code).toBe('PRODUTO_MUDOU');
    const salvo = respostas.find((r) => r.status === 200).body.data.produto;
    expect(await buscar(id)).toEqual(salvo);
    expect(erroDe(await editar('Três'))).toEqual([409, 'PRODUTO_MUDOU', undefined]);
  });

  test('categoria usa a escrita que já existe, mas o próprio produto pode corrigir a sua', async () => {
    const kg = await criarUnidade('Kg');
    const alface = await criarProduto([item(kg, true)], { nome: 'Alface', categoria: 'folhas' });
    const editar = async (categoria, versao) =>
      (await admin.chamar('put', `/produtos/${alface.id}`, corpo([item(kg, true)], { nome: 'ALFACE', categoria, versao }))).body.data.produto;
    expect(await editar('Folhas', 1)).toMatchObject({ nome: 'ALFACE', categoria: 'Folhas' });
    expect((await criarProduto([item(kg, true)], { nome: 'Couve', categoria: ' FÓLHAS ' })).categoria).toBe('Folhas');
    expect((await editar('folhas', 2)).categoria).toBe('Folhas');
  });

  test('salvar o produto e desativar a unidade ao mesmo tempo nunca deixa os dois', async () => {
    for (let i = 0; i < 10; i += 1) {
      const caixa = await criarUnidade(`Caixa ${i}`);
      const criar = () => admin.chamar('post', '/produtos', corpo([item(caixa, true)], { nome: `Tomate ${i}` }));
      const desativar = () => admin.chamar('patch', `/unidades/${caixa.id}`, { ativo: false });
      const [a, b] = await Promise.all(i % 2 ? [criar(), desativar()] : [desativar(), criar()]);
      expect([a.status, b.status].filter((s) => s === 409)).toHaveLength(1);
    }
    expect(await sql('select 1 from produtos p join produto_unidades v on v.produto_id = p.id join unidades u on u.id = v.unidade_id where p.ativo and v.ativo and not u.ativo')).toEqual([]);
  });
});

test('só admin usa; a leitura passa pelo RLS e a escrita exige Origin', async () => {
  const kg = await criarUnidade('Kg');
  const { id } = await criarProduto([item(kg, true)]);
  const cliente = await sistema.dentro(await sistema.comoCliente('Bia', '10900000009'));
  const funcionario = await sistema.dentro(FUNCIONARIO);
  for (const [pessoa, status] of [[sistema.navegador(), 401], [cliente, 403], [funcionario, 403]]) {
    for (const url of ['/unidades', '/produtos', `/produtos/${id}`]) expect((await pessoa.chamar('get', url)).status).toBe(status);
  }
  const semOrigem = await request(sistema.servidor).put(`/api/produtos/${id}/foto`).set({ Host: 'localhost', 'Content-Type': 'image/jpeg', Cookie: `sessao=${admin.cookies.sessao}` }).send(montarJpeg());
  expect(erroDe(semOrigem)).toEqual([403, 'ORIGEM_RECUSADA', undefined]);
  await sql('drop policy ler on produtos');
  try {
    expect((await admin.chamar('get', '/produtos')).body.data.produtos).toEqual([]);
  } finally {
    await sql('create policy ler on produtos for select using ((select meu_papel()) is not null)');
  }
});

describe('foto', () => {
  let produto;
  beforeEach(async () => {
    produto = await criarProduto([item(await criarUnidade('Kg'), true)]);
  });
  // Um pool de verdade, em que a gravação da foto falha: na própria consulta ou depois do `commit` já feito.
  const quebrarGravacao = ({ depoisDoCommit = false } = {}) => {
    const { pool } = banco;
    let gravou = false;
    const falhar = () => Promise.reject(new Error('conexão caiu'));
    sistema.app.locals.pool = {
      query: (...args) => pool.query(...args),
      connect: async () => {
        const db = await pool.connect();
        return {
          on: (...args) => db.on(...args),
          off: (...args) => db.off(...args),
          release: (...args) => db.release(...args),
          query: async (texto, valores) => {
            const grava = /update produtos set foto_path/.test(texto);
            if (grava && !depoisDoCommit) return falhar();
            const resposta = await db.query(texto, valores);
            // Só o `commit` da gravação: o da conferência que vem depois funciona.
            if (texto === 'commit' && gravou) {
              gravou = false;
              return falhar();
            }
            gravou ||= grava;
            return resposta;
          },
        };
      },
    };
  };

  test('guarda limpa, serve para qualquer um, troca e tira', async () => {
    const suja = montarJpeg({ extras: [bloco(0xe1, 'Exif\0\0GPS'), bloco(0xfe, 'comentário')], depois: 'sobra' });
    const primeira = (await enviarFoto(produto.id, suja)).body.data.produto;
    expect(primeira).toEqual({ ...produto, fotoUrl: expect.stringMatching(/^\/api\/fotos\/produtos\/[0-9a-f-]{36}\.jpg$/) });
    const servida = await sistema.navegador().chamar('get', urlDa(primeira));
    expect(servida.status).toBe(200);
    expect(servida.body).toEqual(montarJpeg());
    expect(servida.headers).toMatchObject({
      'content-type': 'image/jpeg', 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=31536000, immutable',
    });

    const segunda = (await enviarFoto(produto.id, montarJpeg({ largura: 10 }))).body.data.produto;
    expect(segunda.fotoUrl).not.toBe(primeira.fotoUrl);
    expect(arquivos()).toEqual([path.basename(segunda.fotoUrl)]);
    const velha = await admin.chamar('get', urlDa(primeira));
    expect([...erroDe(velha), velha.headers['cache-control']]).toEqual([404, 'FOTO_NAO_ENCONTRADA', undefined, 'no-store']);

    for (let i = 0; i < 2; i += 1) expect((await admin.chamar('delete', `/produtos/${produto.id}/foto`)).body.data.produto.fotoUrl).toBeNull();
    expect(arquivos()).toEqual([]);
  });

  test('o que não serve é recusado e não deixa arquivo', async () => {
    const casos = [
      [Buffer.from('89504e470d0a1a0a', 'hex'), 'image/jpeg', 400, 'FOTO_INVALIDA'],
      [montarJpeg().subarray(0, -2), 'image/jpeg', 400, 'FOTO_INVALIDA'],
      [undefined, 'image/jpeg', 400, 'FOTO_INVALIDA'],
      [montarJpeg({ altura: 1601 }), 'image/jpeg', 400, 'FOTO_INVALIDA'],
      [montarJpeg({ depois: Buffer.alloc(1024 * 1024) }), 'image/jpeg', 413, 'CORPO_GRANDE_DEMAIS'],
      [montarJpeg(), 'image/png', 415, 'TIPO_NAO_SUPORTADO'],
      ['{}', 'application/json', 415, 'TIPO_NAO_SUPORTADO'],
    ];
    for (const [bytes, tipo, ...esperado] of casos) expect(erroDe(await enviarFoto(produto.id, bytes, tipo)).slice(0, 2)).toEqual(esperado);
    for (const id of ['x', randomUUID()]) expect(erroDe(await enviarFoto(id, montarJpeg()))[1]).toBe('PRODUTO_NAO_ENCONTRADO');
    expect(arquivos()).toEqual([]);
    expect((await buscar(produto.id)).fotoUrl).toBeNull();
  });

  test('endereço fora do formato responde 404', async () => {
    fs.writeFileSync(path.join(pasta, 'segredo.jpg'), 'x');
    for (const nome of ['..%2fsegredo.jpg', '%2e%2e%2fsegredo.jpg', '..%5csegredo.jpg', 'x.jpg', `${randomUUID()}.png`, `${randomUUID()}.jpg`]) {
      const res = await admin.chamar('get', `/fotos/produtos/${nome}`);
      expect([nome, res.status, res.headers['cache-control']]).toEqual([nome, 404, 'no-store']);
    }
  });

  test('transação que falha apaga só o arquivo novo e mantém a foto antiga', async () => {
    const antiga = (await enviarFoto(produto.id, montarJpeg())).body.data.produto;
    quebrarGravacao();
    expect((await enviarFoto(produto.id, montarJpeg())).status).toBe(500);
    expect(arquivos()).toEqual([path.basename(antiga.fotoUrl)]);
    expect(await buscar(produto.id)).toEqual(antiga);
  });

  test('conexão que cai com o commit já feito não apaga a foto que valeu', async () => {
    quebrarGravacao({ depoisDoCommit: true });
    expect((await enviarFoto(produto.id, montarJpeg())).status).toBe(500);
    sistema.app.locals.pool = banco.pool;
    const { fotoUrl } = await buscar(produto.id);
    expect(fotoUrl).not.toBeNull();
    expect(log.mock.calls.map(([erro]) => String(erro))).toEqual(['Error: conexão caiu']);
    expect(arquivos()).toEqual([path.basename(fotoUrl)]);
  });

  test('falha ao apagar a antiga vai para o log e não muda a resposta', async () => {
    await enviarFoto(produto.id, montarJpeg());
    const { fotos } = sistema.app.locals;
    sistema.app.locals.fotos = { ...fotos, apagar: () => Promise.reject(new Error('sem permissão')) };
    const res = await enviarFoto(produto.id, montarJpeg());
    expect([res.status, arquivos().length, log.mock.calls.length]).toEqual([200, 2, 1]);
  });

  test('envios ao mesmo tempo deixam uma foto só', async () => {
    const respostas = await Promise.all(Array.from({ length: 5 }, () => enviarFoto(produto.id, montarJpeg())));
    expect(respostas.map((r) => r.status)).toEqual(Array(5).fill(200));
    expect(arquivos()).toEqual([path.basename((await buscar(produto.id)).fotoUrl)]);
  });
});
