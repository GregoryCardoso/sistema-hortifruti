'use client';

import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import { hora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { METODOS, useDiaDosRecebidos, useRecebidos } from '@/lib/recebimentos';
import { useQuemEntrou } from '@/lib/sessao';
import { verPagamento } from '@/lib/telas';
import styles from '../../mais/fornecedores/Fornecedor.module.css';

export default function ListaDeRecebidos() {
  const [dia, mudarDia] = useDiaDosRecebidos();
  const consulta = useRecebidos(dia);
  const admin = useQuemEntrou().usuario?.papel === 'admin';
  return (
    <div className={styles.tela}>
      <Campo rotulo="Dia" name="data" type="date" max={consulta.data?.hoje} value={dia || (consulta.data?.hoje ?? '')} onChange={(event) => mudarDia(event.target.value)} />
      {!admin && <p>Só o que você recebeu.</p>}
      <Consulta consulta={consulta} textoAtualizando="Procurando...">
        {({ pagamentos }) =>
          pagamentos.length === 0 ? (
            <p>Nenhum pagamento neste dia.</p>
          ) : (
            <Cartoes>
              {pagamentos.map(({ id, cliente, valorCentavos, metodo, recebidoEm, recebidoPor, estornadoEm }) => (
                <Cartao
                  key={id}
                  href={admin ? verPagamento(id) : undefined}
                  titulo={cliente}
                  destaque={reais(valorCentavos)}
                  detalhes={[`${METODOS[metodo]}, ${hora(recebidoEm)}`, recebidoPor ? `Recebido por ${recebidoPor}` : null]}
                  etiquetas={estornadoEm ? ['Estornado'] : []}
                  desativado={estornadoEm !== null}
                />
              ))}
            </Cartoes>
          )
        }
      </Consulta>
    </div>
  );
}
