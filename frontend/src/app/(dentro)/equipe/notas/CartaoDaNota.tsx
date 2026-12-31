import Cartao from '@/components/Cartao';
import { diaDaSemana } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { NOME_DO_STATUS } from '@/lib/notas';
import { NOME_DA_SITUACAO_DO_PAGAMENTO } from '@/lib/recebimentos';
import { numeroDaNota } from '@/lib/pedidos';
import type { NotaDaLista } from '@/types/api';

// Em Notas e em Hoje. Quem chama diz que tela o cartão abre.
export default function CartaoDaNota({ nota: { numero, cliente, endereco, dataEntrega, status, totalCentavos, pendencias, situacaoPagamento }, href }: { nota: NotaDaLista; href: string }) {
  const total = `${pendencias > 0 ? 'Total até agora' : 'Total'} ${reais(totalCentavos)}`;
  const etiquetas = [NOME_DO_STATUS[status]];
  if (status === 'entregue' && situacaoPagamento) etiquetas.push(NOME_DA_SITUACAO_DO_PAGAMENTO[situacaoPagamento]);
  // Na cancelada não há mais o que resolver.
  if (pendencias > 0 && status !== 'cancelada') etiquetas.push(pendencias === 1 ? '1 pendência' : `${pendencias} pendências`);
  return <Cartao href={href} titulo={cliente} detalhes={[numeroDaNota(numero), `Entrega ${diaDaSemana(dataEntrega)}`, endereco, total]} etiquetas={etiquetas} />;
}
