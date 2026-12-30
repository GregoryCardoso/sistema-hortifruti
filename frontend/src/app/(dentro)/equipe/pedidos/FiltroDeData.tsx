import type { RefObject } from 'react';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';

type Props = { campo: RefObject<HTMLInputElement | null>; data: string; onMudar: (data: string) => void };

// O filtro de Pedidos e de Somar por produto. `data` vazia é todas. Usar em uma `secao`.
export default function FiltroDeData({ campo, data, onMudar }: Props) {
  return (
    <>
      <Campo
        ref={campo}
        rotulo="Data da entrega"
        name="data"
        type="date"
        dica={data ? undefined : 'Mostrando todas as datas.'}
        value={data}
        onChange={(event) => onMudar(event.target.value)}
      />
      {data && (
        <Button
          variant="secundaria"
          onClick={() => {
            onMudar('');
            // O botão tocado some.
            campo.current?.focus();
          }}
        >
          Todas as datas
        </Button>
      )}
    </>
  );
}
