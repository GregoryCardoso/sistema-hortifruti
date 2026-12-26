// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import AvisoVersaoNova from './AvisoVersaoNova';

class Worker extends EventTarget {
  state = 'installing';
  postMessage = vi.fn();
  mudarPara(state: string) {
    this.state = state;
    this.dispatchEvent(new Event('statechange'));
  }
}

class Registro extends EventTarget {
  installing: Worker | null = null;
  waiting: Worker | null = null;
  active: Worker | null = null;
  update = vi.fn(async () => {});
}

async function abrir(registro: Registro, controller: Worker | null) {
  vi.stubEnv('NODE_ENV', 'production');
  const container = Object.assign(new EventTarget(), { controller, register: vi.fn(async () => registro) });
  Object.defineProperty(navigator, 'serviceWorker', { value: container, configurable: true });
  await act(async () => {
    render(<AvisoVersaoNova />);
  });
  return container;
}

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

const aviso = () => screen.queryByText('Há uma versão nova.');

function instalar(registro: Registro) {
  const novo = new Worker();
  registro.installing = novo;
  registro.dispatchEvent(new Event('updatefound'));
  registro.installing = null;
  registro.waiting = novo;
  act(() => novo.mudarPara('installed'));
  return novo;
}

test('na primeira instalação não avisa', async () => {
  const registro = new Registro();
  const container = await abrir(registro, null);
  instalar(registro);
  expect(aviso()).not.toBeInTheDocument();
  expect(container.register).toHaveBeenCalledWith('/sw.js', { updateViaCache: 'none' });
});

test('com versão ativa, avisa e só troca depois do toque', async () => {
  const registro = new Registro();
  registro.active = new Worker();
  await abrir(registro, registro.active);
  const nova = instalar(registro);
  expect(aviso()).toBeInTheDocument();
  expect(nova.postMessage).not.toHaveBeenCalled();

  const botao = screen.getByRole('button', { name: 'Atualizar' });
  fireEvent.click(botao);
  fireEvent.click(botao);
  expect(nova.postMessage).toHaveBeenCalledTimes(1);
  expect(nova.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
});

test('avisa quando outra aba troca a versão', async () => {
  const registro = new Registro();
  registro.active = new Worker();
  const container = await abrir(registro, registro.active);
  expect(aviso()).not.toBeInTheDocument();
  act(() => void container.dispatchEvent(new Event('controllerchange')));
  expect(aviso()).toBeInTheDocument();
});

test('procura versão nova ao abrir e ao voltar para a frente', async () => {
  const registro = new Registro();
  await abrir(registro, null);
  expect(registro.update).toHaveBeenCalledTimes(1);
  document.dispatchEvent(new Event('visibilitychange'));
  expect(registro.update).toHaveBeenCalledTimes(2);
});
