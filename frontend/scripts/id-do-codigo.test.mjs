import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, expect, test } from 'vitest';
import { idDoCodigo } from './id-do-codigo.mjs';

let raiz;
function gravar(arquivo, conteudo) {
  const destino = path.join(raiz, arquivo);
  mkdirSync(path.dirname(destino), { recursive: true });
  writeFileSync(destino, conteudo);
}

beforeEach(() => {
  raiz = mkdtempSync(path.join(os.tmpdir(), 'código com espaço '));
  for (const arquivo of ['src/app/page.tsx', 'public/icone.svg', 'next.config.ts', 'package-lock.json']) gravar(arquivo, 'x');
});
afterEach(() => rmSync(raiz, { recursive: true, force: true }));

test('o id só muda quando muda algo que vai para o build', () => {
  const antes = idDoCodigo(raiz);
  expect(antes).toMatch(/^[0-9a-f]{16}$/);
  gravar('src/app/page.test.tsx', 'novo');
  gravar('scripts/outro.mjs', 'novo');
  expect(idDoCodigo(raiz)).toBe(antes);

  const vistos = new Set([antes]);
  for (const arquivo of ['src/app/page.tsx', 'public/icone.svg', 'next.config.ts', 'package-lock.json', 'src/nova.ts']) {
    gravar(arquivo, 'novo');
    vistos.add(idDoCodigo(raiz));
  }
  rmSync(path.join(raiz, 'src/nova.ts'));
  gravar('src/outra.ts', 'novo');
  vistos.add(idDoCodigo(raiz));
  expect(vistos.size).toBe(7);
});
