'use client';

import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import Foto from '@/components/Foto';
import Button from '@/components/ui/Button';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import { FOTO_NAO_ABRE, reduzirFoto } from '@/lib/foto';
import styles from '../fornecedores/Fornecedor.module.css';

const LADO_DA_FOTO = 1600;

// A foto escolhida e ainda não enviada. Fica só nesta tela.
export function useComprovante() {
  const [escolhida, setEscolhida] = useState<{ foto: Blob; url: string } | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const [falha, setFalha] = useState('');
  useEffect(() => {
    if (escolhida) return () => URL.revokeObjectURL(escolhida.url);
  }, [escolhida]);

  async function escolher(arquivo: File) {
    setAbrindo(true);
    setFalha('');
    try {
      const foto = await reduzirFoto(arquivo, LADO_DA_FOTO);
      setEscolhida({ foto, url: URL.createObjectURL(foto) });
    } catch {
      setFalha(FOTO_NAO_ABRE);
    } finally {
      setAbrindo(false);
    }
  }
  return { escolhida, abrindo, falha, escolher, tirar: () => setEscolhida(null) };
}

type Props = { comprovante: ReturnType<typeof useComprovante>; travado: boolean; onMudar?: () => void };

export default function EscolherComprovante({ comprovante: { escolhida, abrindo, falha, escolher, tirar }, travado, onMudar }: Props) {
  const arquivo = useRef<HTMLInputElement>(null);

  function aoMudar(event: ChangeEvent<HTMLInputElement>) {
    const escolhido = event.target.files?.[0];
    // Vazio, para escolher o mesmo arquivo de novo também contar.
    event.target.value = '';
    if (!escolhido || travado) return;
    onMudar?.();
    void escolher(escolhido);
  }

  return (
    <div className={styles.secao}>
      {escolhida && <Foto url={escolhida.url} alt="Foto que você escolheu" tamanho="grande" />}
      {/* Sem `capture`, o celular oferece a câmera e a galeria: o comprovante do Pix é uma imagem guardada. */}
      <input ref={arquivo} type="file" accept="image/*" hidden aria-label="Foto do comprovante" onChange={aoMudar} />
      <Button variant="secundaria" loading={abrindo} onClick={() => !travado && arquivo.current?.click()}>
        {escolhida ? 'Escolher outra foto' : 'Pôr foto do comprovante'}
      </Button>
      {escolhida && !abrindo && (
        <Button
          variant="secundaria"
          onClick={() => {
            if (travado) return;
            tirar();
            onMudar?.();
          }}
        >
          Ficar sem esta foto
        </Button>
      )}
      {falha && (
        <div role="alert">
          <ErroDoCampo>{falha}</ErroDoCampo>
        </div>
      )}
    </div>
  );
}
