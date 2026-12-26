const { limparJpeg } = require('./jpeg');
const { bloco, montarJpeg } = require('./jpegDeTeste');

const limpar = (bytes) => limparJpeg(bytes, 1600);
const recusa = expect.objectContaining({ status: 400, code: 'FOTO_INVALIDA' });

test('foto já limpa sai igual', () => {
  expect(limpar(montarJpeg())).toEqual(montarJpeg());
  expect(limpar(montarJpeg({ largura: 1600, altura: 1600 }))).toEqual(montarJpeg({ largura: 1600, altura: 1600 }));
});

test('tira localização, comentário, foto escondida e o que vem depois do fim; mantém a cor', () => {
  const cores = [bloco(0xe2, 'ICC_PROFILE\0\x01\x01perfil'), bloco(0xee, 'Adobe\0\x64\0\0\0\0\0')];
  const sujos = [
    bloco(0xe1, 'Exif\0\0GPS SEGREDO'), bloco(0xe1, 'http://ns.adobe.com/xap/1.0/\0SEGREDO'), bloco(0xfe, 'SEGREDO'),
    bloco(0xe2, 'MPF\0SEGREDO'), bloco(0xe0, 'JFXX\0SEGREDO'), bloco(0xed, 'Photoshop 3.0\0SEGREDO'), bloco(0xef, 'SEGREDO'),
  ];
  const limpa = limpar(montarJpeg({ extras: [sujos[0], cores[0], ...sujos.slice(1), cores[1]], depois: '<script>SEGREDO' }));
  expect(limpa).toEqual(montarJpeg({ extras: cores }));
  expect(limpa.includes('SEGREDO')).toBe(false);
});

test('tira a miniatura do JFIF e mantém a densidade', () => {
  const foto = montarJpeg();
  const jfif = Buffer.from('JFIF\0\x01\x02\x01\0\x48\0\x48', 'latin1');
  const trocar = (conteudo) => Buffer.concat([foto.subarray(0, 2), bloco(0xe0, conteudo), foto.subarray(20)]);
  const limpa = limpar(trocar(Buffer.concat([jfif, Buffer.from([1, 2]), Buffer.from('SEGREDO')])));
  expect(limpa).toEqual(trocar(Buffer.concat([jfif, Buffer.from([0, 0])])));
  // Bloco pela metade não serve para nada.
  expect(limpar(trocar(jfif))).toEqual(Buffer.concat([foto.subarray(0, 2), foto.subarray(20)]));
});

test('aceita FF repetido antes de um bloco e mais de um desenho', () => {
  const foto = montarJpeg();
  const comFolga = Buffer.concat([foto.subarray(0, 2), Buffer.from([0xff, 0xff]), foto.subarray(2)]);
  expect(limpar(comFolga)).toEqual(foto);
  const { DESENHO } = require('./jpegDeTeste');
  const progressiva = Buffer.concat([foto.subarray(0, -2), DESENHO, foto.subarray(-2)]);
  expect(limpar(progressiva)).toEqual(progressiva);
});

test('cortada em qualquer ponto é recusada', () => {
  const foto = montarJpeg({ extras: [bloco(0xe1, 'Exif\0\0x')] });
  for (let i = 0; i < foto.length; i += 1) expect(() => limpar(foto.subarray(0, i))).toThrow(recusa);
});

test.each([
  ['PNG', Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex')],
  ['HTML', Buffer.from('<html><script>alert(1)</script></html>')],
  ['HTML com começo de JPEG', Buffer.from([0xff, 0xd8, ...Buffer.from('<html></html>'), 0xff, 0xd9])],
  ['sem desenho', Buffer.from([0xff, 0xd8, 0xff, 0xd9])],
  ['largura 1601', montarJpeg({ largura: 1601 })],
  ['altura 1601', montarJpeg({ altura: 1601 })],
  ['altura 0', montarJpeg({ altura: 0 })],
  ['dois tamanhos', montarJpeg({ extras: [require('./jpegDeTeste').tamanho(10, 10)] })],
  ['nada', undefined],
])('%s é recusado', (_nome, bytes) => {
  expect(() => limpar(bytes)).toThrow(recusa);
});
