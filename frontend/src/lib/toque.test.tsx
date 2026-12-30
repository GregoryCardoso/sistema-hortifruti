// @vitest-environment jsdom
// O toque quando algo muda de lugar, com posições simuladas. As de verdade estão em e2e/toque-nas-listas.spec.js.
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { comODedo, simularLugares } from './lugaresDeTeste';
import { useToqueNaLinhaCerta } from './toque';

type Linha = { nome: string; texto?: string; acao?: boolean };
function Lista({ linhas, topo }: { linhas: Linha[]; topo?: string }) {
  const toque = useToqueNaLinhaCerta();
  return (
    <div {...toque}>
      {topo && <p>{topo}</p>}
      {linhas.map(({ nome, texto, acao = true }) => (
        <section key={nome}>
          {texto && <p>{texto}</p>}
          {acao && <a href={`#${nome}`}>{nome}</a>}
        </section>
      ))}
    </div>
  );
}

let pagina: ReturnType<typeof simularLugares>;
let dedo: ReturnType<typeof comODedo>;
// Quem observa o tamanho, chamado pelo teste.
let tamanhoMudou: () => void;
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['performance'] });
  [pagina, dedo] = [simularLugares(), comODedo(fireEvent)];
  vi.stubGlobal('ResizeObserver', class {
    constructor(aoMudar: () => void) {
      tamanhoMudou = aoMudar;
    }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => {
  cleanup();
  pagina.desfazer();
  dedo.desfazer();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});
const passar = (ms: number) => vi.advanceTimersByTime(ms);
const alvo = (nome = 'b') => screen.getByRole('link', { name: nome });
const LONGO = 'Chegou 2,5 de 10,5. Há 12 dias. Sem preço';
const abrir = (linhas: Linha[] = [{ nome: 'a', texto: 'Há 12 dias' }, { nome: 'b' }]) => {
  const { rerender } = render(<Lista linhas={linhas} />);
  return (novas: Linha[], topo?: string) => rerender(<Lista linhas={novas} topo={topo} />);
};

test('o primeiro desenho não conta', () => {
  abrir();
  expect(dedo.tocar(alvo())).toBe(true);
});

test.each<[string, Linha[], string?]>([
  ['o texto de cima quebra', [{ nome: 'a', texto: LONGO }, { nome: 'b' }]],
  ['o texto de cima some', [{ nome: 'a' }, { nome: 'b' }]],
  ['um aviso entra em cima de tudo', [{ nome: 'a', texto: 'Há 12 dias' }, { nome: 'b' }], '1 item aguardando'],
  ['entra um', [{ nome: 'a', texto: 'Há 12 dias' }, { nome: 'c' }, { nome: 'b' }]],
  ['entra um no fim', [{ nome: 'a', texto: 'Há 12 dias' }, { nome: 'b' }, { nome: 'c' }]],
  ['sai um', [{ nome: 'b' }]],
  ['só o link de uma linha sai', [{ nome: 'a', texto: 'Há 12 dias', acao: false }, { nome: 'b' }]],
  ['troca de ordem', [{ nome: 'b' }, { nome: 'a', texto: 'Há 12 dias' }]],
])('%s: o toque é ignorado por 500 ms, e depois volta', (_, linhas, topo) => {
  const mudar = abrir();
  mudar(linhas, topo);
  expect(dedo.tocar(alvo())).toBe(false);
  passar(499);
  expect(dedo.tocar(alvo())).toBe(false);
  passar(1);
  expect(dedo.tocar(alvo())).toBe(true);
});

test('o que não move nada não conta: outro número, a página rolada e um desenho igual', () => {
  const mudar = abrir();
  mudar([{ nome: 'a', texto: 'Há 13 dias' }, { nome: 'b' }]);
  expect(dedo.tocar(alvo())).toBe(true);
  pagina.rolado = 300;
  mudar([{ nome: 'a', texto: 'Há 14 dias' }, { nome: 'b' }]);
  mudar([{ nome: 'a', texto: 'Há 14 dias' }, { nome: 'b' }]);
  expect(dedo.tocar(alvo())).toBe(true);
});

test('o toque que começou antes da mudança não vale, mesmo solto bem depois; o seguinte vale', () => {
  const mudar = abrir();
  dedo.encostar(alvo());
  mudar([{ nome: 'a', texto: LONGO }, { nome: 'b' }]);
  passar(2000);
  expect(dedo.soltar(alvo())).toBe(false);
  expect(dedo.tocar(alvo())).toBe(true);
});

test('o teclado não é bloqueado, e o foco continua', () => {
  const mudar = abrir();
  alvo().focus();
  mudar([{ nome: 'a', texto: LONGO }, { nome: 'b' }]);
  expect(alvo()).toHaveFocus();
  expect(dedo.soltar(alvo(), 0)).toBe(true);
});

test('a letra aumentada ou a tela virada não segura o toque, nem o desenho seguinte, no mesmo lugar; o que chega depois, sim', () => {
  const mudar = abrir();
  // Mais uma linha acima do texto, sem passar pelo React.
  const extra = document.createElement('p');
  extra.textContent = 'x';
  alvo('a').before(extra);
  act(tamanhoMudou);
  expect(dedo.tocar(alvo())).toBe(true);
  mudar([{ nome: 'a', texto: 'Há 13 dias' }, { nome: 'b' }]);
  expect(dedo.tocar(alvo())).toBe(true);
  mudar([{ nome: 'a', texto: LONGO }, { nome: 'b' }]);
  act(tamanhoMudou);
  expect(dedo.tocar(alvo())).toBe(false);
});
