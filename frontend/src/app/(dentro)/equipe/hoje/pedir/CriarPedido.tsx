'use client';

import { useState } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import { combina } from '@/lib/busca';
import { useMemoria } from '@/lib/memoria';
import { useClientesParaPedir } from '@/lib/pedirPara';
import { useRascunhosAbertos } from '@/lib/rascunho';
import { useQuemEntrou } from '@/lib/sessao';
import { telaDePedirPara } from '@/lib/telas';
import type { ClienteParaPedir } from '@/types/api';
import styles from './CriarPedido.module.css';

function Clientes({ clientes, usuarioId }: { clientes: ClienteParaPedir[]; usuarioId: string }) {
  // A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso o campo tem o próprio valor.
  const [guardada, guardar] = useMemoria('busca-de-clientes-para-pedir', '');
  const [busca, setBusca] = useState(guardada);
  const comecados = useRascunhosAbertos(usuarioId);
  if (clientes.length === 0) return <p className={styles.vazia}>Nenhum cliente ativo.</p>;

  const achados = clientes.filter(({ nome }) => combina(busca, nome));
  return (
    <div className={styles.tela}>
      <h2 className={styles.titulo}>Para qual cliente?</h2>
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
      {achados.length === 0 ? (
        <p className={styles.vazia}>{`Nenhum cliente encontrado para “${busca.trim()}”.`}</p>
      ) : (
        <Cartoes>
          {achados.map(({ id, nome }) => (
            <Cartao key={id} href={telaDePedirPara(id)} titulo={nome} etiquetas={comecados.includes(`rascunho:${id}`) ? ['Pedido começado'] : []} />
          ))}
        </Cartoes>
      )}
    </div>
  );
}

export default function CriarPedido() {
  const { usuario } = useQuemEntrou();
  const consulta = useClientesParaPedir();
  return usuario ? <Consulta consulta={consulta}>{(clientes) => <Clientes clientes={clientes} usuarioId={usuario.id} />}</Consulta> : null;
}
