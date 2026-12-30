'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useId } from 'react';
import AtivosEDesativados from '@/components/AtivosEDesativados';
import Cartao, { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import LigarDesligar from '@/components/LigarDesligar';
import ListaDePessoas from '@/components/ListaDePessoas';
import botao from '@/components/ui/Button.module.css';
import { MUDA_COM_CLIENTE, useCliente, usePessoasDoCliente } from '@/lib/cadastros';
import { useGravacao } from '@/lib/envio';
import { CLIENTES } from '@/lib/telas';
import { formatarTelefone } from '@/lib/telefone';
import { ligarCliente } from '@/services/api';
import type { Cliente } from '@/types/api';
import { ClienteNaoEncontrado, clienteSumiu } from '../AbrirCliente';
import styles from './VerCliente.module.css';

const GRAVACAO = { lista: CLIENTES, muda: MUDA_COM_CLIENTE };

// Consulta própria: se só ela falhar, o resto do cliente continua na tela.
function Pessoas({ clienteId, doCliente, jaAvisou }: { clienteId: string; doCliente: string; jaAvisou: boolean }) {
  const consulta = usePessoasDoCliente(clienteId);
  const id = useId();
  return (
    <section aria-labelledby={id} className={styles.secao}>
      <h2 id={id} className={styles.titulo}>
        Pessoas
      </h2>
      <Consulta consulta={consulta} avisarAntiga={!jaAvisou}>
        {(pessoas) => (
          <>
            {pessoas.length === 0 && <p>Nenhuma pessoa cadastrada.</p>}
            <ListaDePessoas
              pessoas={pessoas}
              Titulo="h3"
              abrir={(pessoa) => `${CLIENTES}pessoa/${doCliente}&id=${encodeURIComponent(pessoa.id)}`}
            />
          </>
        )}
      </Consulta>
      <Link href={`${CLIENTES}pessoa-nova/${doCliente}`} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
        Adicionar pessoa
      </Link>
    </section>
  );
}

function TelaDoCliente({ cliente, antiga }: { cliente: Cliente; antiga: boolean }) {
  const { id, nome, telefone, documento, ativo, enderecos } = cliente;
  const ligar = useGravacao(GRAVACAO);
  const idDosEnderecos = useId();
  const doCliente = `?cliente=${encodeURIComponent(id)}`;
  return (
    <>
      <div className={styles.tela}>
        {!ativo && <p className={styles.desativado}>Este cliente está desativado. As pessoas dele não conseguem entrar.</p>}
        <div className={styles.dados}>
          <h2 className={styles.nome}>{nome}</h2>
          <p>{formatarTelefone(telefone)}</p>
          {documento && <p>{`CPF ou CNPJ: ${documento}`}</p>}
        </div>
        <Link href={`${CLIENTES}editar/${doCliente}`} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
          Editar dados
        </Link>
        <section aria-labelledby={idDosEnderecos} className={styles.secao}>
          <h2 id={idDosEnderecos} className={styles.titulo}>
            Endereços
          </h2>
          {enderecos.length === 0 && <p>Nenhum endereço cadastrado.</p>}
          <AtivosEDesativados itens={enderecos} titulo="Desativados" Titulo="h3">
            {(grupo) => (
              <Cartoes>
                {grupo.map((endereco) => (
                  <Cartao
                    key={endereco.id}
                    href={`${CLIENTES}endereco/${doCliente}&id=${encodeURIComponent(endereco.id)}`}
                    titulo={endereco.descricao}
                    detalhes={[endereco.referencia]}
                    desativado={!endereco.ativo}
                  />
                ))}
              </Cartoes>
            )}
          </AtivosEDesativados>
          <Link href={`${CLIENTES}endereco-novo/${doCliente}`} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
            Adicionar endereço
          </Link>
        </section>
        <Pessoas clienteId={id} doCliente={doCliente} jaAvisou={antiga} />
      </div>
      <LigarDesligar
        ativo={ativo}
        coisa="cliente"
        genero="o"
        nome={nome}
        explicacao="As pessoas dele deixam de entrar no sistema agora. Notas, pagamentos e saldo continuam guardados. Você pode reativar quando quiser."
        envio={ligar}
        travado={false}
        mudar={(novo) => ligarCliente(id, novo)}
      />
    </>
  );
}

function Aberto({ id }: { id: string }) {
  const consulta = useCliente(id);
  if (clienteSumiu(consulta.error)) return <ClienteNaoEncontrado />;
  return <Consulta consulta={consulta}>{(cliente, antiga) => <TelaDoCliente cliente={cliente} antiga={antiga} />}</Consulta>;
}

export default function VerCliente() {
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : <ClienteNaoEncontrado />;
}
