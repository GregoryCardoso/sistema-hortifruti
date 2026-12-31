'use client';

import { useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import { diaEHora } from '@/lib/datas';
import { enderecoDaFoto } from '@/services/api';
import type { FotoTirada } from '@/types/api';
import styles from './FotoDaEntrega.module.css';

function UmaFoto({ id }: { id: string }) {
  // Cada tentativa é uma imagem nova: o navegador busca de novo.
  const [tentativa, setTentativa] = useState(0);
  const [falhou, setFalhou] = useState(false);
  const grande = useRef<HTMLDialogElement>(null);
  if (falhou) {
    return (
      <div className={`${styles.quadro} ${styles.falhou}`}>
        <p role="alert">Não foi possível abrir a foto.</p>
        <Button
          variant="secundaria"
          onClick={() => {
            setTentativa(tentativa + 1);
            setFalhou(false);
          }}
        >
          Tentar de novo
        </Button>
      </div>
    );
  }
  const url = enderecoDaFoto(id);
  return (
    <>
      <button type="button" className={styles.quadro} onClick={() => grande.current?.showModal()}>
        {/* eslint-disable-next-line @next/next/no-img-element -- foto privada, que só a API entrega */}
        <img key={tentativa} src={url} alt="Foto da entrega. Toque para ver grande" onError={() => setFalhou(true)} />
      </button>
      <dialog ref={grande} className={styles.grande} aria-label="Foto da entrega">
        {/* eslint-disable-next-line @next/next/no-img-element -- a mesma foto */}
        <img src={url} alt="Foto da entrega" loading="lazy" />
        <Button onClick={() => grande.current?.close()}>Fechar</Button>
      </dialog>
    </>
  );
}

// A hora e a foto, para o cliente e para a equipe. Sem o nome de quem entregou. Em nota não entregue, nada.
export default function FotoDaEntrega({ entrega: { entregueEm, fotos } }: { entrega: { entregueEm: string | null; fotos: FotoTirada[] } }) {
  if (!entregueEm) return null;
  return (
    <div className={styles.bloco}>
      <p>{`Entregue em ${diaEHora(entregueEm)}`}</p>
      {fotos.map(({ id }) => (
        <UmaFoto key={id} id={id} />
      ))}
    </div>
  );
}
