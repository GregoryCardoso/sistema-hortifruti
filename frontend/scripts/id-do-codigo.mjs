// Id do build, calculado do código: o mesmo código gera os mesmos arquivos, e o aviso de versão nova não aparece à toa.
// Não pode ser um texto fixo: o Next compara o id para saber se a tela aberta é de outra versão.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

const FRONTEND = path.join(import.meta.dirname, '..');
const PASTAS = ['src', 'public'];
const ARQUIVOS = ['next.config.ts', 'package-lock.json'];

const ehTeste = (arquivo) => /\.test\.[^/]+$/.test(arquivo);

export function idDoCodigo(raiz = FRONTEND) {
  const dasPastas = PASTAS.flatMap((pasta) =>
    readdirSync(path.join(raiz, pasta), { recursive: true, withFileTypes: true })
      .filter((item) => item.isFile())
      .map((item) => path.relative(raiz, path.join(item.parentPath, item.name)).split(path.sep).join('/'))
      .filter((arquivo) => !ehTeste(arquivo))
  );
  const hash = createHash('sha256');
  for (const arquivo of [...ARQUIVOS, ...dasPastas].sort()) {
    const conteudo = readFileSync(path.join(raiz, arquivo));
    hash.update(`${arquivo}\0${conteudo.length}\0`).update(conteudo);
  }
  return hash.digest('hex').slice(0, 16);
}
