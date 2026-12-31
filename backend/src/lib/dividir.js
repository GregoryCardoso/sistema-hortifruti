// RN26: da nota mais antiga para a mais nova, cada uma recebe o menor entre o que falta nela e o que resta. As notas já vêm nessa ordem.
// Devolve só as que receberam algo, e o que sobrou. Em centavos.
function dividir(valorCentavos, notas) {
  let resta = valorCentavos;
  const partes = [];
  for (const { id, saldoCentavos } of notas) {
    const parte = Math.min(resta, saldoCentavos);
    if (parte > 0) partes.push({ notaId: id, valorCentavos: parte });
    resta -= parte;
  }
  return { partes, sobraCentavos: resta };
}

module.exports = { dividir };
