// Só para os testes: monta um JPEG com os blocos na ordem certa. A imagem em si não faz sentido.
const bloco = (marca, conteudo) => {
  const dados = Buffer.from(conteudo);
  const tamanho = Buffer.alloc(2);
  tamanho.writeUInt16BE(dados.length + 2);
  return Buffer.concat([Buffer.from([0xff, marca]), tamanho, dados]);
};
const INICIO = Buffer.from([0xff, 0xd8]);
const FIM = Buffer.from([0xff, 0xd9]);
const JFIF = bloco(0xe0, 'JFIF\0\x01\x01\0\0\x01\0\x01\0\0');
const TABELA = bloco(0xdb, [0, ...Array(64).fill(1)]);
// FF 00 e FF D0 fazem parte do desenho: não são o fim dele.
const DESENHO = Buffer.concat([bloco(0xda, [1, 1, 0, 0, 63, 0]), Buffer.from([0x12, 0xff, 0x00, 0x34, 0xff, 0xd0, 0x56])]);
const tamanho = (largura, altura) => bloco(0xc0, [8, altura >> 8, altura & 255, largura >> 8, largura & 255, 1, 1, 0x11, 0]);

// `extras` entram logo depois do começo, e `depois`, passado o fim da imagem.
function montarJpeg({ largura = 800, altura = 600, extras = [], depois = '' } = {}) {
  return Buffer.concat([INICIO, JFIF, ...extras, TABELA, tamanho(largura, altura), DESENHO, FIM, Buffer.from(depois)]);
}

module.exports = { DESENHO, bloco, montarJpeg, tamanho };
