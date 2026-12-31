import Selecao from '@/components/ui/Selecao';
import { mesPorExtenso } from '@/lib/datas';

// `aberto` é o mês à vista. Sem ele, o de hoje. `mudar` recebe vazio quando a escolha é o de hoje.
type Props = { hoje: string; meses: string[]; aberto?: string; mudar: (mes: string) => void };

// O mês da conta de um fornecedor, na tela do dono e na dele. Só recebe valores prontos.
export default function MesDaConta({ hoje, meses, aberto = hoje.slice(0, 7), mudar }: Props) {
  const opcoes = meses.includes(aberto) ? meses : [...meses, aberto].sort().reverse();
  return (
    <Selecao rotulo="Mês" name="mes" value={aberto} onChange={(event) => mudar(event.target.value === hoje.slice(0, 7) ? '' : event.target.value)}>
      {opcoes.map((um) => (
        <option key={um} value={um}>
          {mesPorExtenso(um)}
        </option>
      ))}
    </Selecao>
  );
}
