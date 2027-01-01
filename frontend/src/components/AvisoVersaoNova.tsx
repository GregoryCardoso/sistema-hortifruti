'use client';

import { useEffect, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import { versaoEmBaixo } from '@/lib/margemDoFoco';
import styles from './AvisoVersaoNova.module.css';

const UMA_HORA_MS = 60 * 60 * 1000;

// Registra o service worker e avisa quando há versão nova. Nunca recarrega sozinho,
// para não perder o que a pessoa está digitando.
export default function AvisoVersaoNova() {
  const [haVersaoNova, setHaVersaoNova] = useState(false);
  const [atualizando, setAtualizando] = useState(false);
  const registro = useRef<ServiceWorkerRegistration | null>(null);
  const pediuAtualizacao = useRef(false);

  useEffect(() => {
    if (process.env.NODE_ENV !== 'production' || !('serviceWorker' in navigator)) return;

    const { serviceWorker } = navigator;
    const limpeza = new AbortController();
    const { signal } = limpeza;
    const tinhaControle = serviceWorker.controller !== null;

    // Na primeira instalação não há versão ativa, então não há o que avisar.
    function conferirEspera(atual: ServiceWorkerRegistration) {
      if (!signal.aborted && atual.waiting && atual.active) setHaVersaoNova(true);
    }

    function acompanhar(atual: ServiceWorkerRegistration) {
      atual.installing?.addEventListener('statechange', () => conferirEspera(atual), { signal });
    }

    function procurar() {
      // Sem internet a busca falha, e a próxima tentativa resolve.
      registro.current?.update().catch(() => {});
    }

    serviceWorker
      .register('/sw.js', { updateViaCache: 'none' })
      .then((atual) => {
        if (signal.aborted) return;
        registro.current = atual;
        atual.addEventListener('updatefound', () => acompanhar(atual), { signal });
        acompanhar(atual);
        conferirEspera(atual);
        procurar();
      })
      .catch((err: unknown) => console.warn('O app não pôde ser preparado para abrir sem internet.', err));

    // Outra aba atualizou: esta só mostra o aviso.
    serviceWorker.addEventListener(
      'controllerchange',
      () => {
        if (tinhaControle && !pediuAtualizacao.current) setHaVersaoNova(true);
      },
      { signal }
    );
    document.addEventListener(
      'visibilitychange',
      () => {
        if (document.visibilityState === 'visible') procurar();
      },
      { signal }
    );
    const relogio = setInterval(procurar, UMA_HORA_MS);

    return () => {
      limpeza.abort();
      clearInterval(relogio);
    };
  }, []);

  function atualizar() {
    if (pediuAtualizacao.current) return;
    pediuAtualizacao.current = true;
    setAtualizando(true);

    const nova = registro.current?.waiting;
    // Outra aba já trocou a versão: basta recarregar.
    if (!nova) {
      window.location.reload();
      return;
    }

    let recarregou = false;
    nova.addEventListener('statechange', () => {
      const terminou = nova.state === 'activated' || nova.state === 'redundant';
      if (!terminou || recarregou) return;
      recarregou = true;
      window.location.reload();
    });
    nova.postMessage({ type: 'SKIP_WAITING' });
  }

  return (
    <div role="status">
      {haVersaoNova && (
        <div ref={versaoEmBaixo} data-ha-versao="" className={styles.aviso}>
          <div>
            <p>Há uma versão nova.</p>
            <p>Termine o que está fazendo antes.</p>
          </div>
          <Button variant="destaque" loading={atualizando} onClick={atualizar}>
            Atualizar
          </Button>
        </div>
      )}
    </div>
  );
}
