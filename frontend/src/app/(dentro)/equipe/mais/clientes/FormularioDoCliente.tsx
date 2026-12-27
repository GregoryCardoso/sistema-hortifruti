'use client';

import { useEffect, useRef, useState } from 'react';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import VerComoFicou from '@/components/VerComoFicou';
import { MUDA_COM_CLIENTE } from '@/lib/cadastros';
import { useEnvio, useGravacao } from '@/lib/envio';
import { CLIENTES, verCliente } from '@/lib/telas';
import { formatarTelefone } from '@/lib/telefone';
import { alterarCliente, criarCliente } from '@/services/api';
import type { Cliente } from '@/types/api';

const GRAVACAO = { lista: CLIENTES, muda: MUDA_COM_CLIENTE };

type Props = { cliente?: Cliente; verComoFicou?: () => Promise<void> };

// Sem `cliente`, cria um novo. Nos dois casos, termina na tela do cliente.
export default function FormularioDoCliente({ cliente, verComoFicou }: Props) {
  const { enviando, erro, gravar } = useGravacao(GRAVACAO);
  const recarga = useEnvio();
  const [nome, setNome] = useState(cliente?.nome ?? '');
  const [telefone, setTelefone] = useState(cliente ? formatarTelefone(cliente.telefone) : '');
  const [documento, setDocumento] = useState(cliente?.documento ?? '');
  const campoNome = useRef<HTMLInputElement>(null);
  const campoTelefone = useRef<HTMLInputElement>(null);
  const campoDocumento = useRef<HTMLInputElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'nome') campoNome.current?.focus();
    if (erro?.field === 'telefone') campoTelefone.current?.focus();
    if (erro?.field === 'documento') campoDocumento.current?.focus();
  }, [erro]);

  function aoEnviar() {
    recarga.limparErro();
    const dados = { nome, telefone, documento };
    void gravar({
      acao: () => (cliente ? alterarCliente(cliente.id, { ...dados, versao: cliente.versao }) : criarCliente(dados)),
      aviso: 'Cliente salvo.',
      sujeito: `O cliente ${nome.trim()}`.trim(),
      feito: 'salvo',
      irPara: ({ id }) => verCliente(id),
    });
  }

  const erroDe = (campo: string) => (erro?.field === campo ? erro.message : undefined);
  return (
    <Formulario
      erro={erro && !['nome', 'telefone', 'documento'].includes(erro.field ?? '') ? erro.message : undefined}
      saida={erro?.code === 'CLIENTE_MUDOU' && verComoFicou && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
      botao="Salvar"
      enviando={enviando}
      esperando={recarga.enviando}
      onEnviar={aoEnviar}
    >
      <Campo
        ref={campoNome}
        rotulo="Nome do cliente"
        name="nome"
        autoComplete="off"
        maxLength={80}
        value={nome}
        onChange={(event) => setNome(event.target.value)}
        erro={erroDe('nome')}
      />
      <Campo
        ref={campoTelefone}
        rotulo="Telefone de contato"
        type="tel"
        name="telefone"
        autoComplete="off"
        value={telefone}
        onChange={(event) => setTelefone(event.target.value)}
        erro={erroDe('telefone')}
        dica={cliente && 'O telefone para entrar no sistema fica em Pessoas.'}
      />
      <Campo
        ref={campoDocumento}
        rotulo="CPF ou CNPJ (opcional)"
        name="documento"
        autoComplete="off"
        maxLength={20}
        value={documento}
        onChange={(event) => setDocumento(event.target.value)}
        erro={erroDe('documento')}
        dica="Não é preciso para vender."
      />
    </Formulario>
  );
}
