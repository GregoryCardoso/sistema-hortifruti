export const FOTO_NAO_ABRE = 'Este aparelho não abre esta foto. Escolha uma em JPG ou PNG, ou tire uma foto agora.';
const QUALIDADE = 0.8;

// Devolve um JPEG com no máximo `maximo` pixels no maior lado. Falha se o aparelho não abre o arquivo.
// Desenhar de novo põe a foto em pé e deixa para trás a localização e os outros dados gravados nela.
export async function reduzirFoto(arquivo: Blob, maximo: number): Promise<Blob> {
  const url = URL.createObjectURL(arquivo);
  try {
    const imagem = new Image();
    imagem.src = url;
    await imagem.decode();
    const { naturalWidth, naturalHeight } = imagem;
    const escala = Math.min(1, maximo / Math.max(naturalWidth, naturalHeight));
    const tela = document.createElement('canvas');
    tela.width = Math.max(1, Math.round(naturalWidth * escala));
    tela.height = Math.max(1, Math.round(naturalHeight * escala));
    const desenho = tela.getContext('2d');
    if (!desenho || naturalWidth === 0 || naturalHeight === 0) throw new Error(FOTO_NAO_ABRE);
    // JPEG não tem transparência: sem isto, o fundo de um PNG ficaria preto.
    desenho.fillStyle = '#ffffff';
    desenho.fillRect(0, 0, tela.width, tela.height);
    desenho.imageSmoothingQuality = 'high';
    desenho.drawImage(imagem, 0, 0, tela.width, tela.height);
    const foto = await new Promise<Blob | null>((resolve) => tela.toBlob(resolve, 'image/jpeg', QUALIDADE));
    if (!foto) throw new Error(FOTO_NAO_ABRE);
    return foto;
  } finally {
    URL.revokeObjectURL(url);
  }
}
