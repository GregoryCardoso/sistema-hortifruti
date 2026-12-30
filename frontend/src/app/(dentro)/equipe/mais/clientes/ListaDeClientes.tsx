'use client';

import Link from 'next/link';
import AcaoDaTela from '@/components/AcaoDaTela';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import { useClientes } from '@/lib/cadastros';
import { CLIENTES, verCliente } from '@/lib/telas';
import { formatarTelefone } from '@/lib/telefone';
import type { ClienteDaLista } from '@/types/api';
import ListaComBusca from '../ListaComBusca';

function Lista({ clientes }: { clientes: ClienteDaLista[] }) {
  return (
    <Cartoes>
      {clientes.map(({ id, nome, telefone, ativo, enderecosAtivos }) => (
        <Cartao
          key={id}
          href={verCliente(id)}
          titulo={nome}
          detalhes={[formatarTelefone(telefone)]}
          etiquetas={enderecosAtivos === 0 ? ['Sem endereço'] : []}
          desativado={!ativo}
        />
      ))}
    </Cartoes>
  );
}

export default function ListaDeClientes() {
  const consulta = useClientes();
  return (
    <>
      <Consulta consulta={consulta}>
        {(clientes) => (
          <ListaComBusca itens={clientes} coisa="cliente" memoria="busca-de-clientes">
            {(grupo) => <Lista clientes={grupo} />}
          </ListaComBusca>
        )}
      </Consulta>
      <AcaoDaTela>
        <Link href={`${CLIENTES}novo/`} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Novo cliente
        </Link>
      </AcaoDaTela>
    </>
  );
}
