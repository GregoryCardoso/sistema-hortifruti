'use client';

import { useId, useState } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import { diaEHora } from '@/lib/datas';
import type { Envio } from '@/lib/fila';
import { guardarLugarNoFim } from '@/lib/margemDoFoco';
import styles from './AguardandoEnvio.module.css';

const situacaoDe = ({ situacao, desfeito }: Envio) => {
  if (situacao === 'enviado') return 'Já chegou. Falta atualizar a lista.';
  return desfeito ? 'Desfeito. Vai entrar como anulado.' : null;
};

type Props = { envios: Envio[]; explicacao?: string; caminhoDe?: (envio: Envio) => string };

// O que ainda não está na lista, de qualquer dia. Fica fora da conta: o número é sempre o do servidor.
export function Aguardando({ envios, explicacao, caminhoDe }: Props) {
  const id = useId();
  if (envios.length === 0) return null;
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        {`Aguardando envio (${envios.length})`}
      </h2>
      {explicacao && <p>{explicacao}</p>}
      <Cartoes>
        {envios.map((envio) => (
          <Cartao key={envio.id} href={caminhoDe?.(envio)} titulo={envio.texto} detalhes={[diaEHora(new Date(envio.em).toISOString()), situacaoDe(envio)]} />
        ))}
      </Cartoes>
    </section>
  );
}

// Depois da lista. O lugar continua quando algo sai, enquanto estiver à vista: nada se move debaixo do dedo.
export default function AguardandoEnvio(props: Props) {
  const [houve, setHouve] = useState(false);
  if (props.envios.length > 0 && !houve) setHouve(true);
  if (!houve) return null;
  return (
    <div ref={guardarLugarNoFim}>
      <Aguardando {...props} />
    </div>
  );
}
