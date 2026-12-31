import type { ComponentProps } from 'react';
import CampoDeDinheiro from '@/components/CampoDeDinheiro';
import { ERROS_DO_PRECO, PRECO_MAXIMO, reais } from '@/lib/dinheiro';
import { MAXIMO, subtotal } from '@/lib/quantidade';

const emTexto = (centavos: number) => `Total ${reais(centavos)}`;

type Props = Omit<ComponentProps<typeof CampoDeDinheiro>, 'linha' | 'linhas' | 'erros'> & {
  // Já conta com o preço digitado. `null` enquanto não dá para calcular.
  total: number | null;
  // No lugar do total, enquanto não há. `vazios` são todos os que podem aparecer.
  vazio: string;
  vazios?: readonly string[];
  // A que não muda com a tela aberta. Sem ela, guarda lugar para o maior total possível.
  quantidade?: number;
};

// Preço por unidade, com o total embaixo.
export default function CampoDePreco({ total, vazio, vazios = [vazio], quantidade = MAXIMO, ...props }: Props) {
  return (
    <CampoDeDinheiro
      {...props}
      linha={total === null ? { texto: vazio } : { texto: emTexto(total), forte: true }}
      linhas={[...vazios.map((texto) => ({ texto })), { texto: emTexto(subtotal(quantidade, PRECO_MAXIMO)), forte: true }]}
      erros={Object.values(ERROS_DO_PRECO)}
    />
  );
}
