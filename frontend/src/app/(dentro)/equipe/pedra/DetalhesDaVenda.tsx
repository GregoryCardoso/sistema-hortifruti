import { reais } from '@/lib/dinheiro';
import { CAMPO_DA_FORMA, FORMAS } from '@/lib/pedra';
import { mostrarQuantidade } from '@/lib/quantidade';
import { METODOS } from '@/lib/recebimentos';
import type { VendaNaPedra } from '@/types/api';

// Como foi paga e o que foi vendido, uma coisa por linha.
export default function DetalhesDaVenda({ venda }: { venda: VendaNaPedra }) {
  return (
    <>
      {FORMAS.filter((qual) => venda[CAMPO_DA_FORMA[qual]] > 0).map((qual) => (
        <span key={qual}>{`${METODOS[qual]} ${reais(venda[CAMPO_DA_FORMA[qual]])}`}</span>
      ))}
      {venda.itens.length === 0 && <span>Só o total</span>}
      {venda.itens.map(({ nome, unidade, conteudo, quantidade, precoCentavos }, i) => (
        <span key={i}>{`${mostrarQuantidade(quantidade)} ${unidade}${conteudo ? ` (${conteudo})` : ''} de ${nome}, a ${reais(precoCentavos)}`}</span>
      ))}
    </>
  );
}
