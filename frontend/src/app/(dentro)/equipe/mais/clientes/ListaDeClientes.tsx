'use client';

import Link from 'next/link';
import { useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import AtivosEDesativados from '@/components/AtivosEDesativados';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import botao from '@/components/ui/Button.module.css';
import Campo from '@/components/ui/Campo';
import { combina, combinaTelefone } from '@/lib/busca';
import { useClientes } from '@/lib/cadastros';
import { useMemoria } from '@/lib/memoria';
import { CLIENTES, verCliente } from '@/lib/telas';
import { formatarTelefone } from '@/lib/telefone';
import type { ClienteDaLista } from '@/types/api';
import styles from '../lista.module.css';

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

function ClientesComBusca({ clientes }: { clientes: ClienteDaLista[] }) {
  // A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso o campo tem o próprio valor.
  const [guardada, guardar] = useMemoria('busca-de-clientes', '');
  const [busca, setBusca] = useState(guardada);
  if (clientes.length === 0) return <p className={styles.vazia}>Nenhum cliente cadastrado.</p>;

  const achados = clientes.filter(({ nome, telefone }) => combina(busca, nome, telefone) || combinaTelefone(busca, telefone));
  return (
    <div className={styles.lista}>
      <Campo
        rotulo="Buscar cliente"
        type="search"
        name="busca"
        autoComplete="off"
        enterKeyHint="search"
        value={busca}
        onChange={(event) => {
          setBusca(event.target.value);
          guardar(event.target.value);
        }}
      />
      {achados.length === 0 && <p className={styles.vazia}>{`Nenhum cliente encontrado para “${busca.trim()}”.`}</p>}
      <AtivosEDesativados itens={achados} titulo="Desativados">
        {(grupo) => <Lista clientes={grupo} />}
      </AtivosEDesativados>
    </div>
  );
}

export default function ListaDeClientes() {
  const consulta = useClientes();
  return (
    <>
      <Consulta consulta={consulta}>{(clientes) => <ClientesComBusca clientes={clientes} />}</Consulta>
      <AcaoDaTela>
        <Link href={`${CLIENTES}novo/`} prefetch={false} className={`${botao.button} ${botao.principal}`}>
          Novo cliente
        </Link>
      </AcaoDaTela>
    </>
  );
}
