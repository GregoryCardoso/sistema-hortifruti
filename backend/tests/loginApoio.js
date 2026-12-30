// Apoio dos testes de login: um servidor de verdade, um "navegador" que guarda cookies e pessoas prontas.
const fs = require('fs');
const os = require('os');
const path = require('path');
const request = require('supertest');
const { createApp } = require('../src/app');
const { criarFotosLocais } = require('../src/lib/fotosLocais');
const { gerarConvite, gerarLinkDoAdmin } = require('../src/services/conviteService');

const SENHA = 'feira de sábado';
const LOCAL = { Host: 'localhost', Origin: 'http://localhost' };
const ADMIN = { nome: 'Tio', telefone: '10900000001', papel: 'admin' };
const FUNCIONARIO = { nome: 'Ana', telefone: '10900000002', papel: 'funcionario' };
// Para procurar um número em uma resposta: sorteados, os ids podem ter "777" ou "987" no meio.
const semIds = (texto) => texto.replace(/[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}/g, 'id');
const tokenDe = ({ caminho }) => caminho.split('#')[1];

// `relogio.agora` é o horário do sistema, em milissegundos.
async function ligar(banco, relogio = { agora: Date.now() }) {
  const now = () => new Date(relogio.agora);
  const contexto = { pool: banco.pool, now };
  // As fotos vão para uma pasta só deste arquivo de teste, apagada no fim.
  const pastaDeFotos = fs.mkdtempSync(path.join(os.tmpdir(), 'pedidos fotos '));
  const fotos = criarFotosLocais(pastaDeFotos);
  const arquivosDeFoto = () => (fs.existsSync(path.join(pastaDeFotos, 'produtos')) ? fs.readdirSync(path.join(pastaDeFotos, 'produtos')).sort() : []);
  const app = createApp({ ...contexto, fotos });
  const servidor = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  // Cada chamada a `navegador()` é um aparelho novo.
  function navegador(padrao = {}) {
    const cookies = {};
    async function chamar(metodo, url, corpo, headers = {}) {
      const req = request(servidor)[metodo](`/api${url}`).set({ ...LOCAL, ...padrao, ...headers });
      const enviados = Object.entries(cookies).filter(([nome]) => nome !== 'aparelho' || url.startsWith('/sessao'));
      if (enviados.length > 0) req.set('Cookie', enviados.map(([nome, valor]) => `${nome}=${valor}`).join('; '));
      const res = await (corpo === undefined ? req : req.send(corpo));
      for (const linha of res.headers['set-cookie'] ?? []) {
        const [, nome, valor] = /^(\w+)=([^;]*)/.exec(linha);
        if (valor) cookies[nome] = valor;
        else delete cookies[nome];
      }
      return res;
    }
    return {
      cookies,
      chamar,
      entrar: (telefone, senha = SENHA, headers) => chamar('post', '/sessao', { telefone, senha }, headers),
      sair: () => chamar('delete', '/sessao'),
      usar: (convite, senha = SENHA) => chamar('post', '/convites/usar', { token: tokenDe(convite), senha }),
      quem: async () => (await chamar('get', '/sessao')).body.data.usuario?.nome ?? null,
    };
  }

  async function admin() {
    const aparelho = navegador();
    await aparelho.usar(await gerarLinkDoAdmin(contexto, ADMIN));
    return aparelho;
  }
  const idDe = async (telefone) => (await banco.pool.query('select id from perfis where telefone = $1', [telefone])).rows[0]?.id;
  const convidar = async (dados = FUNCIONARIO) => gerarConvite(contexto, dados, await idDe(ADMIN.telefone));
  async function comoCliente(nome, telefone) {
    const { rows } = await banco.pool.query('insert into clientes (nome, telefone) values ($1, $2) returning id', [`Loja de ${nome}`, telefone]);
    return { nome, telefone, papel: 'cliente', clienteId: rows[0].id };
  }
  async function dentro(dados) {
    const aparelho = navegador();
    await aparelho.usar(await convidar(dados));
    return aparelho;
  }
  async function desligar() {
    await new Promise((resolve) => {
      servidor.close(resolve);
      servidor.closeAllConnections();
    });
    fs.rmSync(pastaDeFotos, { recursive: true, force: true });
  }

  return { app, admin, arquivosDeFoto, comoCliente, contexto, convidar, dentro, desligar, fotos, idDe, navegador, pastaDeFotos, servidor };
}

module.exports = { ADMIN, FUNCIONARIO, LOCAL, SENHA, ligar, semIds, tokenDe };
