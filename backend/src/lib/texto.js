const { ValidationError } = require('../errors/AppError');

// Caractere que não aparece na tela, como espaço sem largura e marca de direção: dois nomes ficariam iguais aos olhos.
// Ficam só os que formam um emoji: a junção entre dois desenhos e o seletor de cor.
const INVISIVEL =
  /(?!(?<=[\p{Extended_Pictographic}\p{Emoji_Modifier}\u{fe0f}])\u{200d}\p{Extended_Pictographic})(?!(?<=\p{Extended_Pictographic})\u{fe0f})(?!\u{fe0f}\u{20e3})\p{Default_Ignorable_Code_Point}/gu;

// Limpa um texto digitado: sem invisíveis, acento em um caractere só, sem espaço nas pontas nem repetido.
// `opcional` vazio vira null. `comLetra` recusa o que só tem sinais, como "--".
function limparTexto(digitado, { field, maximo = Infinity, opcional = false, comLetra = false }) {
  const recusar = (code, message) => {
    throw new ValidationError(code, message, { field });
  };
  const semPontas = (digitado ?? '').replace(INVISIVEL, '').normalize('NFC').trim();
  if (!semPontas) return opcional ? null : recusar('CAMPO_OBRIGATORIO', 'Preencha este campo.');
  // Antes de juntar os espaços, porque quebra de linha e tabulação também são controle.
  if (/\p{Cc}/u.test(semPontas)) recusar('CAMPO_INVALIDO', 'Os dados enviados estão com erro.');
  const texto = semPontas.replace(/\s+/g, ' ');
  if (comLetra && !/[\p{L}\p{N}]/u.test(texto)) recusar('CAMPO_INVALIDO', 'Os dados enviados estão com erro.');
  if ([...texto].length > maximo) recusar('TEXTO_LONGO', `Use no máximo ${maximo} caracteres.`);
  return texto;
}

module.exports = { limparTexto };
