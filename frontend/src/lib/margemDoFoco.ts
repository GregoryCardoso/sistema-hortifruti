// O que fica preso em cima ou embaixo da tela muda de altura com o texto, a letra e a ação de cada tela.
// Usar como `ref` dele: o navegador passa a rolar o campo focado pelo teclado para fora de trás dele.
const reservar = (lado: 'scrollPaddingTop' | 'scrollPaddingBottom') => (el: HTMLElement | null) => {
  if (!el || typeof ResizeObserver === 'undefined') return;
  const { style } = document.documentElement;
  const observador = new ResizeObserver(() => {
    style[lado] = `calc(${el.offsetHeight}px + var(--espaco-5))`;
  });
  observador.observe(el);
  return () => {
    observador.disconnect();
    style[lado] = '';
  };
};

export const presoEmCima = reservar('scrollPaddingTop');
export const presoEmBaixo = reservar('scrollPaddingBottom');
