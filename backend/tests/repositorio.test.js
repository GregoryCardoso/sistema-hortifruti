const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const env = require('../src/config/env');

const RAIZ = path.join(__dirname, '..', '..');

// O que o Git enviaria agora: já versionado ou novo e não ignorado.
function arquivosDoGit() {
  const saida = execFileSync('git', ['ls-files', '-z', '--cached', '--others', '--exclude-standard'], {
    cwd: RAIZ,
    encoding: 'utf8',
  });
  return [...new Set(saida.split('\0'))].filter((nome) => nome && fs.existsSync(path.join(RAIZ, nome)));
}

test('segredos, dependências, builds e fotos ficam fora do Git', () => {
  const arquivos = arquivosDoGit();
  expect(arquivos).toContain('package.json');
  expect(arquivos).toContain('.env.example');
  expect(arquivos.filter((nome) => nome.startsWith('dados/'))).toEqual([]);
  expect(execFileSync('git', ['check-ignore', 'dados/fotos/pedidos/produtos/x.jpg'], { cwd: RAIZ, encoding: 'utf8' }).trim()).toBe('dados/fotos/pedidos/produtos/x.jpg');
  expect(arquivos.filter((nome) => /(^|\/)(\.env(?!\.example$)[^/]*|out|\.next|node_modules)(\/|$)/.test(nome))).toEqual([]);
});

test('nenhum arquivo a enviar contém a senha do banco', () => {
  const senha = Buffer.from(env.db.password);
  // A falha mostra só o nome do arquivo.
  const comSenha = arquivosDoGit().filter((nome) => fs.readFileSync(path.join(RAIZ, nome)).includes(senha));
  expect(comSenha).toEqual([]);
});

test('o PostgreSQL é publicado só em 127.0.0.1', () => {
  const compose = fs.readFileSync(path.join(RAIZ, 'docker-compose.yml'), 'utf8');
  const portas = [...compose.matchAll(/^\s*-\s*"?([^"\n]*:5432)"?\s*$/gm)].map((m) => m[1]);
  expect(portas).toHaveLength(1);
  expect(portas[0]).toMatch(/^127\.0\.0\.1:/);
});
