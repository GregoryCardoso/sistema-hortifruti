'use client';

import { useId, useRef, type ChangeEvent } from 'react';
import Foto from '@/components/Foto';
import Button from '@/components/ui/Button';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import styles from './FormularioDoProduto.module.css';

type Props = { url: string | null; abrindo: boolean; erro?: string; onEscolher: (arquivo: File) => void; onTirar: () => void };

export default function EscolherFoto({ url, abrindo, erro, onEscolher, onTirar }: Props) {
  const id = useId();
  const arquivo = useRef<HTMLInputElement>(null);

  function aoMudar(event: ChangeEvent<HTMLInputElement>) {
    const escolhido = event.target.files?.[0];
    // Vazio, para escolher o mesmo arquivo de novo também contar.
    event.target.value = '';
    if (escolhido) onEscolher(escolhido);
  }

  return (
    <div role="group" aria-labelledby={id}>
      <p id={id} className={styles.rotulo}>
        Foto (opcional)
      </p>
      <div className={styles.foto}>
        {url && <Foto url={url} alt="Foto do produto" tamanho="grande" />}
        {/* Sem `capture`, o celular oferece a câmera e a galeria. */}
        <input ref={arquivo} type="file" accept="image/*" hidden onChange={aoMudar} />
        <Button variant="secundaria" loading={abrindo} onClick={() => arquivo.current?.click()}>
          {url ? 'Trocar foto' : 'Escolher foto'}
        </Button>
        {url && (
          <Button variant="secundaria" onClick={onTirar}>
            Tirar foto do produto
          </Button>
        )}
      </div>
      {erro && (
        <div role="alert">
          <ErroDoCampo>{erro}</ErroDoCampo>
        </div>
      )}
    </div>
  );
}
