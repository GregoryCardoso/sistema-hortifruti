import { vi } from 'vitest';

const LINHA_PX = 24;
const LETRAS_POR_LINHA = 32;

// Só para testes: o jsdom não calcula posição. Aqui, cada texto ocupa uma linha, ou mais se for comprido, e empurra o que vem depois dele.
// `rolado` é quanto a página subiu. `desfazer` volta ao jsdom.
export function simularLugares() {
  const pagina = { rolado: 0 };
  const espiao = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    let top = -pagina.rolado;
    for (const el of document.body.querySelectorAll('*')) {
      if (el === this) break;
      if (el.children.length === 0) top += LINHA_PX * Math.ceil((el.textContent ?? '').length / LETRAS_POR_LINHA);
    }
    return new DOMRect(0, top, 0, 0);
  });
  return Object.assign(pagina, { desfazer: () => espiao.mockRestore() });
}

// O dedo em um link ou botão. `soltar` diz se o toque passou: o jsdom não troca de página, e quem impede é sempre este ouvinte, o último.
export function comODedo(fireEvent: typeof import('@testing-library/react').fireEvent) {
  let passou = false;
  const ouvir = (event: Event) => {
    passou = true;
    event.preventDefault();
  };
  window.addEventListener('click', ouvir);
  const encostar = (alvo: Element) => void fireEvent.pointerDown(alvo);
  const soltar = (alvo: Element, detail = 1) => {
    passou = false;
    fireEvent.click(alvo, { detail });
    return passou;
  };
  return { encostar, soltar, tocar: (alvo: Element) => (encostar(alvo), soltar(alvo)), desfazer: () => window.removeEventListener('click', ouvir) };
}
