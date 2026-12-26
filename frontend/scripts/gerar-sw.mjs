// Cria o sw.js do build. Uso: node scripts/gerar-sw.mjs [pasta], com `out` como padrão.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const FRONTEND = path.join(import.meta.dirname, '..');
const MODELO = path.join(FRONTEND, 'sw', 'sw.modelo.js');

// O português só usa a parte `latin` da fonte.
function fonteDispensavel(arquivo) {
  return /\.(woff2?|ttf|otf)$/.test(arquivo) && !/-latin-(?!ext)/.test(arquivo);
}

function entraNaLista(arquivo) {
  const oculto = arquivo.split('/').some((parte) => parte.startsWith('.'));
  return !oculto && arquivo !== 'sw.js' && !arquivo.endsWith('.map') && !fonteDispensavel(arquivo);
}

export function paraEndereco(arquivo) {
  return encodeURI(`/${arquivo.replace(/(^|\/)index\.html$/, '$1')}`);
}

export function listarArquivos(pasta) {
  return readdirSync(pasta, { recursive: true, withFileTypes: true })
    .filter((item) => item.isFile())
    .map((item) => path.relative(pasta, path.join(item.parentPath, item.name)).split(path.sep).join('/'))
    .filter(entraNaLista)
    .sort();
}

export function gerarSw(pasta) {
  if (!existsSync(path.join(pasta, 'index.html'))) {
    throw new Error(`Não há um build em "${pasta}". Rode "npm run build" antes.`);
  }

  const modelo = readFileSync(MODELO, 'utf8');
  const arquivos = listarArquivos(pasta);

  // O modelo entra na conta: mudar só o service worker também é uma versão nova.
  const hash = createHash('sha256').update(modelo);
  for (const arquivo of arquivos) {
    const conteudo = readFileSync(path.join(pasta, arquivo));
    hash.update(`\0${arquivo}\0${conteudo.length}\0`).update(conteudo);
  }
  const versao = hash.digest('hex').slice(0, 16);

  const lista = JSON.stringify(arquivos.map(paraEndereco), null, 2);
  const sw = modelo.replace('__VERSAO__', versao).replace("['__ARQUIVOS__']", () => lista);
  writeFileSync(path.join(pasta, 'sw.js'), sw);
  return { versao, total: arquivos.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const pasta = process.argv[2] ? path.resolve(process.argv[2]) : path.join(FRONTEND, 'out');
  try {
    const { versao, total } = gerarSw(pasta);
    console.log(`sw.js criado: versão ${versao}, ${total} arquivos.`);
  } catch (err) {
    console.error(err.message);
    process.exitCode = 1;
  }
}
