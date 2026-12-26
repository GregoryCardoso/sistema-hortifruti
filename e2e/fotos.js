// Fotos de verdade para os testes, feitas no próprio navegador, sem nenhum arquivo no projeto.
const CORES = { vermelho: [220, 30, 30], verde: [30, 160, 60], azul: [40, 60, 220], amarelo: [240, 210, 40] };

// Quatro cantos de cores diferentes, para mostrar se a foto girou. `cantos` começa em cima, à esquerda, e segue a leitura.
async function desenhar(page, { largura, altura, tipo = 'image/jpeg', cantos = ['vermelho', 'verde', 'azul', 'amarelo'] }) {
  const base64 = await page.evaluate(
    ({ largura: w, altura: h, tipo: mime, cores }) => {
      const tela = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const c = tela.getContext('2d');
      cores.forEach((cor, i) => {
        if (!cor) return;
        c.fillStyle = `rgb(${cor.join()})`;
        c.fillRect((i % 2) * (w / 2), Math.floor(i / 2) * (h / 2), w / 2, h / 2);
      });
      return tela.toDataURL(mime, 0.95).split(',')[1];
    },
    { largura, altura, tipo, cores: cantos.map((nome) => nome && CORES[nome]) }
  );
  return Buffer.from(base64, 'base64');
}

const SEGREDO = 'GPS-SEGREDO';
const bloco = (marca, dados) => {
  const topo = Buffer.from([0xff, marca, 0, 0]);
  topo.writeUInt16BE(dados.length + 2, 2);
  return Buffer.concat([topo, dados]);
};
// Põe em um JPEG a orientação "girar 90 graus", a localização, um comentário e algo depois do fim, como um celular faria.
function comoDoCelular(jpeg) {
  const tiff = Buffer.alloc(8 + 2 + 24 + 4 + 2 + 12 + 4);
  tiff.write('MM\0*', 0, 'latin1');
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(2, 8);
  // Orientação 6.
  tiff.writeUInt16BE(0x0112, 10);
  tiff.writeUInt16BE(3, 12);
  tiff.writeUInt32BE(1, 14);
  tiff.writeUInt16BE(6, 18);
  // Onde começam os dados de localização, com um item: hemisfério sul.
  tiff.writeUInt16BE(0x8825, 22);
  tiff.writeUInt16BE(4, 24);
  tiff.writeUInt32BE(1, 26);
  tiff.writeUInt32BE(38, 30);
  tiff.writeUInt16BE(1, 38);
  tiff.writeUInt16BE(1, 40);
  tiff.writeUInt16BE(2, 42);
  tiff.writeUInt32BE(2, 44);
  tiff.write('S\0', 48, 'latin1');
  const exif = bloco(0xe1, Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff, Buffer.from(SEGREDO)]));
  return Buffer.concat([jpeg.subarray(0, 2), exif, bloco(0xfe, Buffer.from(`comentário ${SEGREDO}`)), jpeg.subarray(2), Buffer.from(`<script>${SEGREDO}</script>`)]);
}

// Abre a foto como o navegador mostra: tamanho e o nome da cor de cada canto.
const olhar = (page, url) =>
  page.evaluate(
    async ({ endereco, cores }) => {
      const img = new Image();
      img.src = endereco;
      await img.decode();
      const { naturalWidth: w, naturalHeight: h } = img;
      const tela = Object.assign(document.createElement('canvas'), { width: w, height: h });
      const c = tela.getContext('2d');
      c.drawImage(img, 0, 0);
      const corEm = (x, y) => {
        const [r, g, b] = c.getImageData(Math.floor(w * x), Math.floor(h * y), 1, 1).data;
        const perto = Object.entries({ ...cores, branco: [255, 255, 255], preto: [0, 0, 0] }).find(([, cor]) => cor.every((v, i) => Math.abs(v - [r, g, b][i]) < 25));
        return perto ? perto[0] : [r, g, b].join();
      };
      return { tamanho: [w, h], cantos: [corEm(0.25, 0.25), corEm(0.75, 0.25), corEm(0.25, 0.75), corEm(0.75, 0.75)] };
    },
    { endereco: url, cores: CORES }
  );

module.exports = { SEGREDO, comoDoCelular, desenhar, olhar };
