'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import AcaoDaTela from '@/components/AcaoDaTela';
import Consulta from '@/components/Consulta';
import ListaDePessoas from '@/components/ListaDePessoas';
import botao from '@/components/ui/Button.module.css';
import { useFornecedor, usePessoasDoFornecedor } from '@/lib/cadastros';
import { fornecedorSumiu } from '@/lib/contaDoFornecedor';
import { telaDaPessoaDoFornecedor, telaDeNovaPessoaDoFornecedor } from '@/lib/telas';
import styles from '../Fornecedor.module.css';
import { FornecedorNaoEncontrado } from '../Partes';

function Aberto({ id }: { id: string }) {
  const consulta = useFornecedor(id);
  const pessoas = usePessoasDoFornecedor(id);
  if (fornecedorSumiu(consulta.error)) return <FornecedorNaoEncontrado />;
  return (
    <Consulta consulta={consulta}>
      {({ nome, ativo }, antiga) => (
        <div className={styles.tela}>
          {!ativo && <p className={styles.desativado}>Este fornecedor está desativado. As pessoas dele não conseguem entrar.</p>}
          <div className={styles.dados}>
            <h2 className={styles.titulo}>{nome}</h2>
            <p>Quem entra vê só as entregas, os preços e os recebimentos deste fornecedor.</p>
          </div>
          <Consulta consulta={pessoas} avisarAntiga={!antiga}>
            {(lista) => (
              <>
                {lista.length === 0 && <p>Ninguém entra por este fornecedor. O acesso é opcional.</p>}
                <ListaDePessoas pessoas={lista} abrir={(pessoa) => telaDaPessoaDoFornecedor(id, pessoa.id)} Titulo="h3" />
              </>
            )}
          </Consulta>
          {ativo ? (
            <AcaoDaTela>
              <Link href={telaDeNovaPessoaDoFornecedor(id)} prefetch={false} className={`${botao.button} ${botao.principal}`}>
                Adicionar pessoa
              </Link>
            </AcaoDaTela>
          ) : (
            <p>Reative para adicionar pessoa.</p>
          )}
        </div>
      )}
    </Consulta>
  );
}

export default function AcessoDoFornecedor() {
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : <FornecedorNaoEncontrado />;
}
