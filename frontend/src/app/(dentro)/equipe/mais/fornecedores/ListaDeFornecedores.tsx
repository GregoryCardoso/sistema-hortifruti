'use client';

import Link from 'next/link';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { useFornecedores } from '@/lib/cadastros';
import { contaEmTexto, textoSemPreco } from '@/lib/contaDoFornecedor';
import { FORNECEDORES, verFornecedor } from '@/lib/telas';
import { formatarTelefone } from '@/lib/telefone';
import ListaComBusca from '../ListaComBusca';

export default function ListaDeFornecedores() {
  const consulta = useFornecedores();
  return (
    <>
      <Consulta consulta={consulta}>
        {(fornecedores) => (
          <ListaComBusca itens={fornecedores} coisa="fornecedor" memoria="busca-de-fornecedores">
            {(grupo) => (
              <Cartoes>
                {grupo.map(({ id, nome, telefone, ativo, faltaPagarCentavos, semPreco }) => (
                  <Cartao
                    key={id}
                    href={verFornecedor(id)}
                    titulo={nome}
                    detalhes={[telefone && formatarTelefone(telefone), contaEmTexto({ faltaPagarCentavos, semPreco }), semPreco > 0 ? textoSemPreco(semPreco) : null]}
                    desativado={!ativo}
                  />
                ))}
              </Cartoes>
            )}
          </ListaComBusca>
        )}
      </Consulta>
      <AcaoDaTela>
        <Link href={`${FORNECEDORES}novo/`} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Novo fornecedor
        </Link>
      </AcaoDaTela>
    </>
  );
}
