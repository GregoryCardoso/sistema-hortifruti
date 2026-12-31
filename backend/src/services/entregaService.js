// A rota (seção 4): o que está para sair, em rota e entregue hoje, a saída do galpão e a entrega com foto (RN23 e RN24). Para a equipe inteira.
// O funcionário só alcança o que já vê em Hoje: hoje, amanhã e atrasadas. A janela é conferida aqui, e o RLS é a segunda barreira.
const { randomUUID } = require('crypto');
const { ConflictError, NotFoundError, ValidationError } = require('../errors/AppError');
const { escrever, lerComo } = require('../config/transacao');
const { limparJpeg } = require('../lib/jpeg');
const { juntarNomes } = require('../lib/ordem');
const { ehUuid } = require('../lib/uuid');
const entregaModel = require('../models/entregaModel');
const notaModel = require('../models/notaModel');
const { apagarSeSobrou } = require('./arquivoDeFoto');
const { invalido, marcaDe, naoEncontrada, paraEquipe } = require('./notaService');
const { diasDe, funcionarioVe } = require('./painelService');

const MAXIMO_POR_SAIDA = 100;
// As que vão inteiras com a lista, para o celular entregar sem internet.
const MAXIMO_DE_INTEIRAS = 100;
const LADO_MAXIMO = 1600;
const TRINTA_DIAS = 30 * 24 * 60 * 60;

const alcanca = (papel, dias) => (nota) => papel === 'admin' || funcionarioVe(nota, dias);
const comZeros = (numero) => String(numero).padStart(4, '0');

// Sem autores nem histórico, também para o admin: ele os tem em Notas.
const paraEntregar = (nota) => ({ ...paraEquipe(nota), referencia: nota.referencia, marca: marcaDe(nota) });
const lerNota = (db, id) => notaModel.buscar(db, id, { comAutores: false });

async function ver({ pool, now }, { id: usuarioId, papel }) {
  const dias = diasDe(now());
  const vale = alcanca(papel, dias);
  // Sem limite: a tela não pode esconder nota a entregar.
  return lerComo(
    pool,
    usuarioId,
    async (db) => {
      const listar = async (filtros) => (await notaModel.listar(db, { antigasPrimeiro: true, ...filtros })).filter(vale);
      const emRota = await listar({ status: ['em_rota'] });
      const paraSair = await listar({ status: ['confirmada'] });
      const entreguesHoje = await listar({ status: ['entregue'], entregueEm: dias.hoje });
      const inteiras = [...emRota, ...paraSair.filter(({ dataEntrega }) => dataEntrega <= dias.amanha)].slice(0, MAXIMO_DE_INTEIRAS).map(({ id }) => id);
      const notas = await notaModel.buscarVarias(db, inteiras, { comAutores: false });
      return { ...dias, emRota, paraSair, entreguesHoje, notas: notas.map(paraEntregar) };
    },
    // Uma nota que muda de seção no meio não pode vir nas duas nem sumir.
    { mesmoInstante: true }
  );
}

async function buscar({ pool, now }, { id: usuarioId, papel }, id) {
  const nota = ehUuid(id) && (await lerComo(pool, usuarioId, (db) => lerNota(db, id)));
  if (!nota || !alcanca(papel, diasDe(now()))(nota)) throw naoEncontrada();
  return paraEntregar(nota);
}

function naoSai(notas) {
  const numeros = juntarNomes(notas.map(({ numero }) => comZeros(numero)));
  const quais = notas.length === 1 ? `A nota ${numeros} não está mais emitida.` : `As notas ${numeros} não estão mais emitidas.`;
  return new ConflictError('NOTA_NAO_SAI', `${quais} Nenhuma saiu. Confira a lista e tente de novo.`, { field: 'notas' });
}

// Ou saem todas, ou nenhuma. A que já está em rota não dá erro: repetir depois de uma resposta perdida é seguro.
async function sair({ pool, now }, { id: usuarioId, papel }, { notas: pedidas }) {
  if (pedidas.length === 0 || pedidas.length > MAXIMO_POR_SAIDA || !pedidas.every(ehUuid)) throw invalido('notas');
  const ids = [...new Set(pedidas.map((id) => id.toLowerCase()))];
  return escrever(pool, async (db) => {
    await notaModel.travarParaSair(db, ids);
    // Lidas depois da trava: quem esperou decide pelo que vale agora.
    const agora = now();
    const notas = await notaModel.listarSituacao(db, ids);
    if (notas.length < ids.length || !notas.every(alcanca(papel, diasDe(agora)))) throw naoEncontrada();
    const presas = notas.filter(({ status }) => !['confirmada', 'em_rota'].includes(status));
    if (presas.length > 0) throw naoSai(presas);
    const sairam = await notaModel.iniciarRota(db, ids);
    for (const notaId of sairam) await notaModel.registrarStatus(db, { notaId, antes: 'confirmada', depois: 'em_rota', feitoPor: usuarioId, agora });
    return { sairam: sairam.length };
  });
}

// Tudo vem no endereço, em texto: o corpo é só a foto.
function limparEnvio({ pessoaId, haSegundos, marca }, usuario) {
  for (const [field, valor] of Object.entries({ pessoaId, haSegundos, marca })) {
    if (!valor) throw new ValidationError('CAMPO_OBRIGATORIO', 'Preencha este campo.', { field });
  }
  if (pessoaId !== usuario.id) throw new ConflictError('OUTRA_PESSOA', 'A conta mudou neste aparelho. Entre de novo com a sua.');
  if (!/^\d{1,7}$/.test(haSegundos) || Number(haSegundos) > TRINTA_DIAS) throw invalido('haSegundos');
  return { haSegundos: Number(haSegundos), marca };
}

// O que aquele envio fez, se ele já tinha chegado. Antes de qualquer regra: a nota atrasada some para o funcionário ao ser entregue.
async function jaFeita(db, { notaId, fotoId, usuario }) {
  const feita = await entregaModel.buscarFeita(db, fotoId);
  if (!feita) return null;
  if (feita.notaId !== notaId || feita.enviadaPor !== usuario.id) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
  const { numero, cliente, entregueEm } = feita;
  return { notaId, numero, cliente, entregueEm };
}

function conferirSePodeEntregar(nota, { papel, dias, marca }) {
  if (!nota) throw naoEncontrada();
  // A que outra pessoa acabou de entregar já não aparece para o funcionário, mas ele precisa saber o que houve.
  const entregue = nota.status === 'entregue' && (papel === 'admin' || nota.dataEntrega <= dias.amanha);
  if (entregue) throw new ConflictError('JA_ENTREGUE', 'Esta nota já foi entregue.');
  if (!alcanca(papel, dias)(nota)) throw naoEncontrada();
  if (!['confirmada', 'em_rota'].includes(nota.status)) {
    throw new ConflictError('STATUS_NAO_PERMITE', `Esta nota está ${nota.status} e não pode ser entregue.`);
  }
  if (marcaDe(nota) !== marca) throw new ConflictError('NOTA_MUDOU', 'Esta nota mudou depois que você abriu. Confira os itens antes de entregar.');
}

// Foto e conclusão em um envio só: não há nota entregue sem foto, nem foto sem entrega. Repetir com o mesmo `fotoId` devolve o resultado.
// Vale a hora em que a foto foi tirada (RN24). Quem esqueceu de marcar a saída entrega direto, e ela é gravada sozinha.
async function concluir({ pool, now, fotos }, usuario, id, fotoId, digitados, bytes) {
  const { haSegundos, marca } = limparEnvio(digitados, usuario);
  if (!ehUuid(id)) throw naoEncontrada();
  if (!ehUuid(fotoId)) throw invalido('fotoId');
  const envio = { notaId: id.toLowerCase(), fotoId: fotoId.toLowerCase(), usuario };
  const agora = now();
  const tiradaEm = new Date(agora.getTime() - haSegundos * 1000);
  const feita = await escrever(pool, (db) => jaFeita(db, envio));
  if (feita) return { entrega: feita, repetido: true };

  // Antes da transação: a nota não fica travada esperando o disco.
  const caminho = `entregas/${randomUUID()}.jpg`;
  await fotos.gravar(caminho, limparJpeg(bytes, LADO_MAXIMO));
  const { notaId } = envio;
  const sobrou = () =>
    apagarSeSobrou({ pool, fotos }, caminho, async (db) => {
      await notaModel.travar(db, notaId);
      return entregaModel.fotoEmUso(db, caminho);
    });
  let resultado;
  try {
    resultado = await escrever(pool, async (db) => {
      await notaModel.travar(db, notaId);
      const repetida = await jaFeita(db, envio);
      if (repetida) return { entrega: repetida, repetido: true };
      const nota = await notaModel.buscar(db, notaId);
      conferirSePodeEntregar(nota, { papel: usuario.papel, dias: diasDe(agora), marca });
      const gravou = await entregaModel.guardarFoto(db, { id: envio.fotoId, notaId, caminho, enviadaPor: usuario.id, tiradaEm, agora });
      if (!gravou) throw new ConflictError('ID_JA_USADO', 'Não foi possível enviar. Tente de novo.');
      await entregaModel.entregar(db, { notaId, entreguePor: usuario.id, entregueEm: tiradaEm });
      const passo = { notaId, feitoPor: usuario.id, agora: tiradaEm };
      if (nota.status === 'confirmada') await notaModel.registrarStatus(db, { ...passo, antes: 'confirmada', depois: 'em_rota', automatico: true });
      await notaModel.registrarStatus(db, { ...passo, antes: 'em_rota', depois: 'entregue' });
      return { entrega: { notaId, numero: nota.numero, cliente: nota.cliente, entregueEm: tiradaEm }, repetido: false };
    });
  } catch (err) {
    await sobrou();
    throw err;
  }
  if (resultado.repetido) await sobrou();
  return resultado;
}

// Fora do que a pessoa pode ver, é como se não existisse.
async function lerFoto({ pool, now, fotos }, { id: usuarioId, papel, clienteId }, fotoId) {
  const foto = ehUuid(fotoId) && (await lerComo(pool, usuarioId, (db) => entregaModel.buscarFoto(db, fotoId)));
  const pode = foto && (papel === 'cliente' ? foto.clienteId === clienteId : alcanca(papel, diasDe(now()))(foto));
  const bytes = pode && (await fotos.ler(foto.fotoPath));
  if (!bytes) throw new NotFoundError('FOTO_NAO_ENCONTRADA', 'Foto não encontrada.');
  return bytes;
}

module.exports = { buscar, concluir, lerFoto, sair, ver };
