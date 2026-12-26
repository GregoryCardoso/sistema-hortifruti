import TelaSituacao, { situacaoDoErro, VERIFICANDO } from '@/components/TelaSituacao';
import Button from '@/components/ui/Button';

type Props = { falha: Error | null; tentando: boolean; tentarDeNovo: () => void };

// Enquanto não se sabe quem entrou. Também cobre os encaminhamentos: nada da tela aparece antes da hora.
export default function SemPessoa({ falha, tentando, tentarDeNovo }: Props) {
  if (!falha) return <TelaSituacao situacao={VERIFICANDO} />;
  return (
    <TelaSituacao situacao={situacaoDoErro(falha)}>
      <Button loading={tentando} onClick={tentarDeNovo}>
        Tentar de novo
      </Button>
    </TelaSituacao>
  );
}
