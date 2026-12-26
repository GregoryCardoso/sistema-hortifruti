const { ValidationError } = require('../errors/AppError');

const INICIO = 0xd8;
const FIM = 0xd9;
const DADOS = 0xda;
// Tabelas que o desenho usa: DHT, DAC, DQT e DRI.
const TABELAS = new Set([0xc4, 0xcc, 0xdb, 0xdd]);
// APP0, APP2 e APP14, só com o conteúdo que muda a cor ou o formato. O APP2 também pode trazer outra foto dentro.
const APP0 = 0xe0;
const APPS = { [APP0]: 'JFIF\0', 0xe2: 'ICC_PROFILE\0', 0xee: 'Adobe' };

// SOF: traz altura e largura. C4, C8 e CC ficam no meio da faixa, mas são outra coisa.
const ehTamanho = (marca) => marca >= 0xc0 && marca <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marca);
const ehReinicio = (marca) => marca >= 0xd0 && marca <= 0xd7;

const invalida = () => new ValidationError('FOTO_INVALIDA', 'Não foi possível usar esta foto. Escolha outra.');

// O JFIF pode trazer uma miniatura, que seria outra foto. Ficam só os 14 bytes fixos, com miniatura de 0 x 0.
const JFIF_FIXO = 14;
function semMiniatura(bloco) {
  if (bloco.length < 4 + JFIF_FIXO) return Buffer.alloc(0);
  const limpo = Buffer.from(bloco.subarray(0, 4 + JFIF_FIXO));
  limpo.writeUInt16BE(2 + JFIF_FIXO, 2);
  limpo.fill(0, 2 + JFIF_FIXO);
  return limpo;
}

// Onde acaba o desenho que começa em `inicio`: na primeira marca que não faz parte dele.
function fimDosDados(bytes, inicio) {
  for (let i = inicio; i + 1 < bytes.length; i += 1) {
    if (bytes[i] !== 0xff) continue;
    const seguinte = bytes[i + 1];
    if (seguinte !== 0x00 && seguinte !== 0xff && !ehReinicio(seguinte)) return i;
  }
  throw invalida();
}

// Copia só o que é preciso para desenhar a foto. Localização, modelo do celular, comentário e o que vier
// depois do fim ficam de fora. Recusa o que não é um JPEG inteiro ou passa de `maximo` pixels de lado.
function limparJpeg(bytes, maximo) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== INICIO) throw invalida();
  const partes = [bytes.subarray(0, 2)];
  let temTamanho = false;
  let temDados = false;
  let i = 2;

  for (;;) {
    if (bytes[i] !== 0xff) throw invalida();
    // Pode haver FF repetido antes da marca.
    while (bytes[i + 1] === 0xff) i += 1;
    const marca = bytes[i + 1];
    if (marca === FIM) {
      if (!temDados) throw invalida();
      return Buffer.concat([...partes, Buffer.from([0xff, FIM])]);
    }
    // Daqui em diante todo bloco tem tamanho. Marca sem tamanho fora do lugar é arquivo com defeito.
    if (marca === undefined || marca < 0xc0 || ehReinicio(marca) || marca === INICIO || i + 4 > bytes.length) throw invalida();
    const tamanho = bytes.readUInt16BE(i + 2);
    const fim = i + 2 + tamanho;
    if (tamanho < 2 || fim > bytes.length) throw invalida();
    const bloco = bytes.subarray(i, fim);

    if (ehTamanho(marca)) {
      if (temTamanho || tamanho < 11) throw invalida();
      const altura = bloco.readUInt16BE(5);
      const largura = bloco.readUInt16BE(7);
      if (altura === 0 || largura === 0 || Math.max(altura, largura) > maximo) throw invalida();
      temTamanho = true;
      partes.push(bloco);
    } else if (marca === DADOS) {
      if (!temTamanho) throw invalida();
      const depois = fimDosDados(bytes, fim);
      if (depois === fim) throw invalida();
      temDados = true;
      partes.push(bytes.subarray(i, depois));
      i = depois;
      continue;
    } else if (TABELAS.has(marca) || (APPS[marca] && bloco.toString('latin1', 4, 4 + APPS[marca].length) === APPS[marca])) {
      partes.push(marca === APP0 ? semMiniatura(bloco) : bloco);
    }
    i = fim;
  }
}

module.exports = { limparJpeg };
