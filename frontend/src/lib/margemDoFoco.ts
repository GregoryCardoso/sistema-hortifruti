// O que fica preso em cima ou embaixo da tela muda de altura com o texto, a letra e a ação de cada tela.
// Cada um diz aqui a sua altura, usada em globals.css: o campo focado pelo teclado rola para fora de trás dele, e um fica acima do outro.
type Altura = '--altura-em-cima' | '--altura-da-base' | '--altura-das-faixas' | '--altura-do-aviso' | '--altura-da-versao';

function medir(el: HTMLElement, aoMudar: (altura: number) => void, aoSair?: () => void, altura = (de: HTMLElement) => de.offsetHeight) {
  if (typeof ResizeObserver === 'undefined') return;
  const observador = new ResizeObserver(() => aoMudar(altura(el)));
  observador.observe(el);
  return () => {
    observador.disconnect();
    aoSair?.();
  };
}
const dizerAltura = (nome: Altura, tambem?: (altura: number) => void) => (el: HTMLElement | null) => {
  if (!el) return;
  const { style } = document.documentElement;
  return medir(
    el,
    (altura) => {
      style.setProperty(nome, `${altura}px`);
      tambem?.(altura);
    },
    () => style.removeProperty(nome)
  );
};

export const presoEmCima = dizerAltura('--altura-em-cima');
export const presoEmBaixo = dizerAltura('--altura-da-base');
export const avisoPreso = dizerAltura('--altura-do-aviso');

// Os avisos soltos por cima do fim da página, um por vez, precisam de folga embaixo do conteúdo. Ela só cresce enquanto a tela é a mesma:
// se diminuísse quando o aviso some, a página rolada até o fim desceria debaixo do dedo.
const alturas = { faixas: 0, versao: 0 };
let folga = 0;
const FOLGA = '--folga-embaixo';
const aumentar = (qual: keyof typeof alturas) => (altura: number) => {
  alturas[qual] = altura;
  folga = Math.max(folga, alturas.faixas, alturas.versao);
  document.documentElement.style.setProperty(FOLGA, `${folga}px`);
};
export const faixasEmBaixo = dizerAltura('--altura-das-faixas', aumentar('faixas'));
export const versaoEmBaixo = dizerAltura('--altura-da-versao', aumentar('versao'));
// Ao abrir outra tela. O que ainda está à vista mede de novo.
export function recomecarFolga(): void {
  const { style } = document.documentElement;
  if (!style.getPropertyValue('--altura-das-faixas')) alturas.faixas = 0;
  folga = Math.max(alturas.faixas, alturas.versao);
  style.setProperty(FOLGA, `${folga}px`);
}

// O lugar de um aviso que some guarda a maior altura que ele teve: o que está em volta não se move.
export const naoEncolher = (el: HTMLElement | null) => {
  if (!el) return;
  // Com a fração: arredondada, a página mudaria 1 px.
  return medir(
    el,
    (altura) => void (el.style.minHeight = `${altura}px`),
    undefined,
    (de) => de.getBoundingClientRect().height
  );
};

// O mesmo, para o fim da página: ali, o vazio que sobra é solto assim que isso não move nada, isto é, com a página no começo ou
// quando há mais página do que ele abaixo da parte à vista. `el` tem um filho só, ou nenhum.
export const guardarLugarNoFim = (el: HTMLElement | null) => {
  const parar = naoEncolher(el);
  if (!el || !parar) return;
  const soltar = () => {
    const altura = el.firstElementChild?.getBoundingClientRect().height ?? 0;
    const sobra = el.getBoundingClientRect().height - altura;
    if (sobra < 1) return;
    if (window.scrollY <= 0 || window.scrollY + window.innerHeight + sobra <= document.documentElement.scrollHeight) el.style.minHeight = `${altura}px`;
  };
  const observador = new MutationObserver(soltar);
  observador.observe(el, { childList: true, subtree: true });
  window.addEventListener('scroll', soltar, { passive: true });
  return () => {
    parar();
    observador.disconnect();
    window.removeEventListener('scroll', soltar);
  };
};
