// Lê o texto de um CSV como o Excel em português: devolve uma linha por registro, pelo título da coluna. Recusa o que estiver fora do formato.
function lerCsv(conteudo) {
  if (!conteudo.startsWith('\uFEFF')) throw new Error('Falta o BOM.');
  const registros = [];
  let registro = [];
  let i = 1;
  while (i < conteudo.length) {
    const [inteiro, comAspas, simples, fim] = /^(?:"((?:[^"]|"")*)"|([^";\r\n]*))(;|\r\n)/.exec(conteudo.slice(i)) ?? [];
    if (inteiro === undefined) throw new Error(`Fora do formato na posição ${i}.`);
    registro.push(comAspas === undefined ? simples : comAspas.replaceAll('""', '"'));
    if (fim !== ';') {
      registros.push(registro);
      registro = [];
    }
    i += inteiro.length;
  }
  if (registro.length > 0) throw new Error('A última linha não terminou.');
  const [titulos, ...linhas] = registros;
  return linhas.map((linha) => {
    if (linha.length !== titulos.length) throw new Error(`Linha com ${linha.length} colunas, e não ${titulos.length}.`);
    return Object.fromEntries(titulos.map((titulo, coluna) => [titulo, linha[coluna]]));
  });
}

module.exports = { lerCsv };
