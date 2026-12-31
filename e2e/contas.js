// Pessoas e links para os testes de login no navegador. Cada arquivo de teste tem o próprio banco, apagado no fim.
const { expect } = require('@playwright/test');
const { criarBanco } = require('../backend/tests/bancoTemporario');
const { gerarConvite, gerarLinkDoAdmin, gerarNovoLink } = require('../backend/src/services/conviteService');
const { estaNoInicio, titulo } = require('./telas');

const SENHA = 'feira de sábado';
const now = () => new Date();
const PAPEIS = { admin: 'Administrador', funcionario: 'Funcionário', cliente: 'Cliente', fornecedor: 'Fornecedor' };

// Telefone que nenhum outro teste deste processo usou.
let ultimo = 0;
const novoTelefone = () => `109${String(10_000_000 + (ultimo += 1))}`;

async function abrirContas() {
  const banco = await criarBanco();
  const contexto = { pool: banco.pool, now };
  const TELEFONE_DO_ADMIN = novoTelefone();
  await gerarLinkDoAdmin(contexto, { telefone: TELEFONE_DO_ADMIN, nome: 'Tio do Teste' });
  const { rows } = await banco.pool.query('select id from perfis');
  const adminId = rows[0].id;

  // Os links saem pelo mesmo service das rotas de admin.
  // `doMesmo` é outra pessoa do mesmo cliente ou fornecedor.
  async function convidar(nome, papel, doMesmo) {
    let { clienteId, fornecedorId } = doMesmo ?? {};
    if (papel === 'cliente' && !clienteId) {
      const criado = await banco.pool.query('insert into clientes (nome, telefone) values ($1, $2) returning id', [`Loja de ${nome}`, novoTelefone()]);
      clienteId = criado.rows[0].id;
    }
    if (papel === 'fornecedor' && !fornecedorId) {
      const criado = await banco.pool.query('insert into fornecedores (nome) values ($1) returning id', [`Horta de ${nome}`]);
      fornecedorId = criado.rows[0].id;
    }
    const telefone = novoTelefone();
    const { caminho } = await gerarConvite(contexto, { nome, telefone, papel, clienteId, fornecedorId }, adminId);
    return { nome, papel, telefone, caminho, clienteId, fornecedorId };
  }
  const novoLink = async ({ telefone }) => {
    const achado = await banco.pool.query('select id from perfis where telefone = $1', [telefone]);
    return (await gerarNovoLink(contexto, achado.rows[0].id, adminId)).caminho;
  };
  const novoLinkDoAdmin = async () => (await gerarLinkDoAdmin(contexto, { telefone: TELEFONE_DO_ADMIN })).caminho;
  const desativar = ({ telefone }) => banco.pool.query('update perfis set ativo = false where telefone = $1', [telefone]);

  const ligarCliente = ({ clienteId }, ativo) => banco.pool.query('update clientes set ativo = $2 where id = $1', [clienteId, ativo]);

  // Sem tela, para testes que não são sobre entrar. O cookie vai para o navegador do teste.
  const enviar = async (base, caminho, corpo) => {
    const res = await fetch(`${base}/api${caminho}`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: base }, body: JSON.stringify(corpo) });
    expect(res.status).toBe(200);
    return /sessao=([^;]+)/.exec(res.headers.get('set-cookie'))[1];
  };
  const criarPelaApi = (base, { caminho }) => enviar(base, '/convites/usar', { token: caminho.split('#')[1], senha: SENHA });
  async function entrarPelaApi(context, base, { telefone }) {
    const value = await enviar(base, '/sessao', { telefone, senha: SENHA });
    await context.addCookies([{ name: 'sessao', value, url: base, httpOnly: true, sameSite: 'Lax' }]);
  }

  return { banco, criarPelaApi, entrarPelaApi, convidar, novoLink, novoLinkDoAdmin, desativar, ligarCliente, admin: { nome: 'Tio do Teste', papel: 'admin', telefone: TELEFONE_DO_ADMIN } };
}

const telefoneNaTela = (t) => `(${t.slice(0, 2)}) ${t.slice(2, 7)}-${t.slice(7)}`;
const campoSenha = (page) => page.getByLabel(/^(Nova senha|Senha)$/);
const botaoEntrar = (page) => page.getByRole('button', { name: 'Entrar', exact: true });
const botaoSalvar = (page) => page.getByRole('button', { name: 'Salvar e entrar' });
const botaoSair = (page) => page.getByRole('button', { name: 'Sair' });
// Entrou e caiu na tela inicial do perfil, com o menu dele.
const estaDentro = (page, { papel }) => estaNoInicio(page, papel);
// Quem é aparece só em Conta, e o aviso do pedido que está sendo montado, só para quem tem um.
const AVISO_DO_RASCUNHO = 'Ao sair, o pedido que você está montando será apagado.';
// Da equipe, o que ainda não saiu do aparelho.
const avisoDaFila = (n) =>
  n === 1
    ? '1 item ainda não foi enviado. Ele fica neste aparelho e só vai quando você entrar de novo aqui.'
    : `${n} itens ainda não foram enviados. Eles ficam neste aparelho e só vão quando você entrar de novo aqui.`;
async function abrirConta(page, { nome, papel }, { comRascunho = false, naoEnviados = 0 } = {}) {
  await page.getByRole('link', { name: 'Conta', exact: true }).tap();
  await expect(titulo(page)).toHaveText('Conta');
  await expect(page.getByRole('main')).toHaveText(`${nome}${PAPEIS[papel]}${naoEnviados ? avisoDaFila(naoEnviados) : ''}${comRascunho ? AVISO_DO_RASCUNHO : ''}Sair`);
}
async function sair(page, pessoa, opcoes) {
  await abrirConta(page, pessoa, opcoes);
  await botaoSair(page).tap();
  await estaFora(page);
}
const estaFora = async (page) => {
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await expect(page).toHaveURL(/\/entrar\/$/);
};

// O app confere a sessão ao voltar para a frente. O evento de verdade sobe até o `window`.
const voltarParaFrente = (page) => page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', { bubbles: true })));

async function criarSenha(page, base, caminho, senha = SENHA) {
  await page.goto(base + caminho);
  await campoSenha(page).fill(senha);
  await botaoSalvar(page).tap();
}
async function entrar(page, telefone, senha = SENHA) {
  await page.getByLabel('Telefone com DDD').fill(telefone);
  await campoSenha(page).fill(senha);
  await botaoEntrar(page).tap();
}

module.exports = {
  SENHA, abrirContas, telefoneNaTela, campoSenha, botaoEntrar, botaoSalvar, botaoSair, estaDentro, estaFora, abrirConta, sair, voltarParaFrente,
  criarSenha, entrar,
};
