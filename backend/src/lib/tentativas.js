const net = require('net');

const MAXIMO_DE_CHAVES = 10000;

// Quem tem IPv6 recebe um bloco inteiro de endereços: contam os quatro primeiros grupos.
function blocoDoIp(ip) {
  const endereco = String(ip).split('%')[0];
  const ipv4 = endereco.replace(/^::ffff:/i, '');
  if (net.isIPv4(ipv4) || !net.isIPv6(endereco)) return ipv4;
  const [inicio, fim] = endereco.split('::');
  const grupos = inicio ? inicio.split(':') : [];
  if (fim !== undefined) {
    const depois = fim ? fim.split(':') : [];
    while (grupos.length + depois.length < 8) grupos.push('0');
    grupos.push(...depois);
  }
  return grupos.slice(0, 4).map((grupo) => parseInt(grupo, 16).toString(16)).join(':');
}

// Conta falhas em memória. Reiniciar o servidor zera, e com mais de um servidor cada um teria a sua conta.
function criarTentativas({ maximoDeChaves = MAXIMO_DE_CHAVES } = {}) {
  // chave -> { total, fim }. A ordem do Map é a do começo de cada janela.
  const contagens = new Map();

  function abrirEspaco(agora) {
    if (contagens.size < maximoDeChaves) return;
    for (const [chave, { fim }] of contagens) if (fim <= agora) contagens.delete(chave);
    while (contagens.size >= maximoDeChaves) contagens.delete(contagens.keys().next().value);
  }

  // `regras` é [{ chave, limite, janelaMs }] e `agora`, em milissegundos.
  // Conta a tentativa em todas as chaves, ou em nenhuma se uma delas já estourou.
  // Devolve { esperaMs } ou { devolver }, que desconta a tentativa que não foi falha.
  function reservar(regras, agora) {
    const atuais = regras.map(({ chave }) => {
      const contagem = contagens.get(chave);
      if (contagem && contagem.fim <= agora) contagens.delete(chave);
      return contagens.get(chave);
    });
    const esperas = regras.map(({ limite }, i) => (atuais[i]?.total >= limite ? atuais[i].fim - agora : 0));
    const esperaMs = Math.max(...esperas);
    if (esperaMs > 0) return { esperaMs };

    const reservas = regras.map(({ chave, janelaMs }, i) => {
      let contagem = atuais[i];
      if (!contagem) {
        abrirEspaco(agora);
        contagem = { total: 0, fim: agora + janelaMs };
        contagens.set(chave, contagem);
      }
      contagem.total += 1;
      return { chave, contagem };
    });

    return {
      devolver() {
        for (const { chave, contagem } of reservas.splice(0)) {
          contagem.total -= 1;
          // A chave pode já estar em outra janela.
          if (contagem.total === 0 && contagens.get(chave) === contagem) contagens.delete(chave);
        }
      },
    };
  }

  return { reservar, tamanho: () => contagens.size };
}

module.exports = { blocoDoIp, criarTentativas };
