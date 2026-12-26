// Links mostrados pelos comandos do terminal. O comando não sabe em que endereço o sistema será aberto.
const AVISO_DO_LINK =
  'Se você abre o sistema em outro endereço, troque o começo do link. Com npm run dev, use a porta 3000.';

const montarLink = (port, caminho) => `http://localhost:${port}${caminho}`;

module.exports = { AVISO_DO_LINK, montarLink };
