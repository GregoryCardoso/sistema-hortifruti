async function main() {
  const env = require('../src/config/env');
  const { criarExemplo } = require('../src/config/exemplo');
  const { notasCriadas, semSenha } = await criarExemplo(env.db);
  console.log(`Banco ${env.db.database}: dados de exemplo prontos. Notas novas: ${notasCriadas}.`);
  if (semSenha.length === 0) return;
  console.log('As pessoas de exemplo ainda não têm senha:');
  for (const { nome, papel, telefone } of semSenha) console.log(`- ${nome}, ${papel}, ${telefone}`);
}

main().catch((err) => {
  console.error(`Não foi possível criar os dados de exemplo. ${err.message}`);
  process.exitCode = 1;
});
