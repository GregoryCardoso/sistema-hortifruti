import { useCallback, useLayoutEffect, useRef, type MouseEvent } from 'react';

// Tempo para a pessoa ver que algo mudou de lugar.
const MUDOU_DE_LUGAR_MS = 500;

type Lugares = Map<Element, { x: number; y: number }>;

// Onde está cada link, botão e campo, a partir do canto de `caixa`: rolar a página não muda nada aqui.
function medir(caixa: Element): Lugares {
  const { left, top } = caixa.getBoundingClientRect();
  return new Map(
    [...caixa.querySelectorAll('a, button, input')].map((el) => {
      const lugar = el.getBoundingClientRect();
      return [el, { x: lugar.left - left, y: lugar.top - top }];
    })
  );
}

// Um que entrou, saiu ou andou. Menos de 1 px é só a conta com fração.
function mudaram(antes: Lugares, agora: Lugares): boolean {
  if (antes.size !== agora.size) return true;
  return [...agora].some(([el, { x, y }]) => {
    const era = antes.get(el);
    return !era || Math.abs(era.x - x) >= 1 || Math.abs(era.y - y) >= 1;
  });
}

// Com a tela já aberta, o que chega pode pôr outro link, botão ou campo debaixo do dedo. O toque que começou antes disso, ou logo depois, é
// ignorado: abre o certo ou nada. O teclado (`detail` zero) não erra de lugar.
// Quem mede é o próprio desenho: use no componente que desenha os links e botões e passe tudo o que volta daqui à caixa deles. Outra
// lista, como a de outro dia, precisa de outra `key`: a primeira medida nunca conta como mudança.
export function useToqueNaLinhaCerta() {
  const caixa = useRef<HTMLElement | null>(null);
  const lugares = useRef<Lugares | null>(null);
  const mudouEm = useRef(-Infinity);
  const comecou = useRef<number | null>(null);
  const cedoDemais = () => (comecou.current ?? performance.now()) < mudouEm.current + MUDOU_DE_LUGAR_MS;

  // Depois de cada desenho, e antes de ele aparecer.
  useLayoutEffect(() => {
    if (!caixa.current) return;
    const agora = medir(caixa.current);
    if (lugares.current && mudaram(lugares.current, agora)) mudouEm.current = performance.now();
    lugares.current = agora;
  });

  // Virar a tela ou aumentar a letra também move, mas foi a própria pessoa, e não algo que chegou: não segura o toque. Só mede de novo,
  // para o desenho seguinte não contar isso como mudança. Medir não muda o tamanho de nada.
  const ref = useCallback((el: HTMLElement | null) => {
    caixa.current = el;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observador = new ResizeObserver(() => void (lugares.current = medir(el)));
    observador.observe(el);
    return () => {
      observador.disconnect();
      caixa.current = null;
    };
  }, []);

  return {
    ref,
    onPointerDownCapture: () => void (comecou.current = performance.now()),
    onPointerCancelCapture: () => void (comecou.current = null),
    // O campo recebe o foco aqui, antes do `click`: o preço seria digitado na linha errada.
    onMouseDownCapture: (event: MouseEvent) => {
      if (event.target instanceof HTMLInputElement && cedoDemais()) event.preventDefault();
    },
    onClickCapture: (event: MouseEvent) => {
      const cedo = cedoDemais();
      comecou.current = null;
      if (event.detail === 0 || !cedo) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
