import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { gerarSw, listarArquivos, paraEndereco } from './gerar-sw.mjs';

let pasta;

function gravar(arquivo, conteudo = 'x') {
  const destino = path.join(pasta, arquivo);
  mkdirSync(path.dirname(destino), { recursive: true });
  writeFileSync(destino, conteudo);
}

beforeEach(() => {
  pasta = mkdtempSync(path.join(os.tmpdir(), 'build com espaço '));
  gravar('index.html');
});
afterEach(() => rmSync(pasta, { recursive: true, force: true }));

test('transforma arquivo em endereço', () => {
  expect(['index.html', 'cliente/notas/index.html', '404.html', 'a b.txt'].map(paraEndereco)).toEqual([
    '/',
    '/cliente/notas/',
    '/404.html',
    '/a%20b.txt',
  ]);
});

test('deixa de fora o próprio sw, os mapas e as fontes que não são latin', () => {
  gravar('sw.js');
  gravar('a.js');
  gravar('a.js.map');
  gravar('manrope-latin-wght-normal.1.woff2');
  gravar('manrope-latin-ext-wght-normal.1.woff2');
  gravar('manrope-greek-wght-normal.1.woff2');
  expect(listarArquivos(pasta)).toEqual(['a.js', 'index.html', 'manrope-latin-wght-normal.1.woff2']);
});

test('a versão só muda quando o conteúdo muda', () => {
  const { versao } = gerarSw(pasta);
  expect(gerarSw(pasta).versao).toBe(versao);
  gravar('index.html', 'y');
  expect(gerarSw(pasta).versao).not.toBe(versao);
});

test('preenche o modelo e gera um script válido', () => {
  const { versao } = gerarSw(pasta);
  const sw = readFileSync(path.join(pasta, 'sw.js'), 'utf8');
  expect(sw).toContain(`const VERSAO = '${versao}'`);
  expect(sw).not.toMatch(/__\w+__/);
  expect(() => new Function(sw)).not.toThrow();
});

test('sem build, falha com explicação', () => {
  rmSync(path.join(pasta, 'index.html'));
  expect(() => gerarSw(pasta)).toThrow('npm run build');
});
