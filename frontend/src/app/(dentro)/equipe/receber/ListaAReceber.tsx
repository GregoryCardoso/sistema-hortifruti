'use client';

import Link from 'next/link';
import { useState } from 'react';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import { combina } from '@/lib/busca';
import { reais } from '@/lib/dinheiro';
import { quantasEmAberto, useAReceber } from '@/lib/recebimentos';
import { useQuemEntrou } from '@/lib/sessao';
import { PEDRA, RECEBIDOS, telaDeReceber } from '@/lib/telas';
import { useToqueNaLinhaCerta } from '@/lib/toque';
import type { AReceber } from '@/types/api';
import { SECUNDARIA } from '../notas/PartesDaNota';
import styles from '../mais/fornecedores/Fornecedor.module.css';

const credito = ({ creditoCentavos }: AReceber) => (creditoCentavos ? `Crédito ${reais(creditoCentavos)}` : null);

function Lista({ clientes }: { clientes: AReceber[] }) {
  const [busca, setBusca] = useState('');
  const toque = useToqueNaLinhaCerta();
  const achados = clientes.filter(({ nome }) => combina(busca, nome));
  const devem = achados.filter(({ notas }) => notas.length > 0);
  const soCredito = achados.filter(({ notas }) => notas.length === 0);
  if (clientes.length === 0) return <p>Nenhuma nota para receber. As notas aparecem aqui depois de entregues.</p>;
  return (
    <>
      <Campo rotulo="Buscar cliente" name="busca" type="search" autoComplete="off" value={busca} onChange={(event) => setBusca(event.target.value)} />
      {achados.length === 0 && <p>Nenhum cliente encontrado.</p>}
      <div {...toque} className={styles.tela}>
        {devem.length > 0 && (
          <Cartoes>
            {devem.map((cliente) => (
              <Cartao
                key={cliente.id}
                href={telaDeReceber(cliente.id)}
                titulo={cliente.nome}
                destaque={reais(cliente.saldoCentavos)}
                detalhes={[quantasEmAberto(cliente.notas.length), credito(cliente)]}
              />
            ))}
          </Cartoes>
        )}
        {soCredito.length > 0 && (
          <section className={styles.secao} aria-labelledby="sem-nota">
            <h2 id="sem-nota" className={styles.titulo}>
              Sem nota em aberto
            </h2>
            <Cartoes>
              {soCredito.map((cliente) => (
                <Cartao key={cliente.id} titulo={cliente.nome} detalhes={[credito(cliente)]} />
              ))}
            </Cartoes>
          </section>
        )}
      </div>
    </>
  );
}

export default function ListaAReceber() {
  const consulta = useAReceber();
  const { usuario } = useQuemEntrou();
  return (
    <div className={styles.tela}>
      {/* O admin tem em Mais. */}
      {usuario?.papel === 'funcionario' && (
        <Link href={PEDRA} prefetch={false} className={SECUNDARIA}>
          Venda na pedra
        </Link>
      )}
      <Link href={RECEBIDOS} prefetch={false} className={SECUNDARIA}>
        Ver recebidos
      </Link>
      <Consulta consulta={consulta}>{(clientes) => <Lista clientes={clientes} />}</Consulta>
    </div>
  );
}
