async function main() {
  const [opcao, ...sobra] = process.argv.slice(2);
  if (sobra.length > 0 || (opcao !== undefined && opcao !== 'links')) {
    throw new Error('Use "npm run exemplo" ou "npm run exemplo links".');
  }
  const linksParaTodas = opcao === 'links';

  const env = require('../src/config/env');
  const { criarExemplo } = require('../src/config/exemplo');
  const { AVISO_DO_LINK, montarLink } = require('../src/config/link');
  const { notasCriadas, links } = await criarExemplo(env.db, { linksParaTodas });
  console.log(`Banco ${env.db.database}: dados de exemplo prontos. Notas novas: ${notasCriadas}.`);
  if (links.length === 0) {
    console.log('Todas as pessoas de exemplo já têm senha. Para gerar links novos, rode "npm run exemplo links".');
    return;
  }
  console.log(linksParaTodas ? 'Links para criar uma nova senha:' : 'Links para as pessoas de exemplo criarem a senha:');
  for (const { nome, papel, telefone, caminho } of links) {
    console.log(`- ${nome}, ${papel}, ${telefone}\n  ${montarLink(env.port, caminho)}`);
  }
  console.log(AVISO_DO_LINK);
}

main().catch((err) => {
  console.error(`Não foi possível criar os dados de exemplo. ${err.message}`);
  process.exitCode = 1;
});
