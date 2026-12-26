'use client';

import { Carrot } from 'lucide-react';
import { useState } from 'react';
import styles from './Foto.module.css';

type Props = { url: string | null; alt?: string; tamanho?: 'pequena' | 'grande' };

// Sem foto, ou se ela não abrir, um desenho fica no lugar. Sem `alt`, o leitor de tela pula: o nome já está ao lado.
export default function Foto({ url, alt = '', tamanho = 'pequena' }: Props) {
  // Guarda qual falhou: a próxima foto tem a sua chance.
  const [quebrada, setQuebrada] = useState<string | null>(null);
  return (
    <span className={`${styles.foto} ${styles[tamanho]}`}>
      {url && url !== quebrada ? (
        // eslint-disable-next-line @next/next/no-img-element -- a foto já vem reduzida, e o site exportado não tem o servidor de imagens do Next
        <img src={url} alt={alt} loading="lazy" decoding="async" onError={() => setQuebrada(url)} />
      ) : (
        <Carrot aria-hidden="true" />
      )}
    </span>
  );
}
