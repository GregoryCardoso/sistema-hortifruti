'use client';

import { useEffect, useRef, useState } from 'react';
import CampoDocumento from '@/components/CampoDocumento';
import LigarDesligar from '@/components/LigarDesligar';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import VerComoFicou from '@/components/VerComoFicou';
import { MUDA_COM_FORNECEDOR } from '@/lib/cadastros';
import { useEnvio, useGravacao } from '@/lib/envio';
import { FORNECEDORES, verFornecedor } from '@/lib/telas';
import { formatarTelefone } from '@/lib/telefone';
import { alterarFornecedor, criarFornecedor, ligarFornecedor } from '@/services/api';
import type { Fornecedor } from '@/types/api';

type Props = { fornecedor?: Fornecedor; verComoFicou?: () => Promise<void> };

// Sem `fornecedor`, cria um novo e termina na lista. Ao editar, volta para ele.
export default function FormularioDoFornecedor({ fornecedor, verComoFicou }: Props) {
  const gravacao = { lista: fornecedor ? verFornecedor(fornecedor.id) : FORNECEDORES, muda: MUDA_COM_FORNECEDOR };
  const { enviando, erro, gravar } = useGravacao(gravacao);
  const ligar = useGravacao(gravacao);
  const recarga = useEnvio();
  const [nome, setNome] = useState(fornecedor?.nome ?? '');
  const [telefone, setTelefone] = useState(formatarTelefone(fornecedor?.telefone ?? ''));
  const [documento, setDocumento] = useState(fornecedor?.documento ?? '');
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
      acao: () => (fornecedor ? alterarFornecedor(fornecedor.id, { ...dados, versao: fornecedor.versao }) : criarFornecedor(dados)),
      aviso: 'Fornecedor salvo.',
      sujeito: `O fornecedor ${nome.trim()}`.trim(),
      feito: 'salvo',
    });
  }

  const erroDe = (campo: string) => (erro?.field === campo ? erro.message : undefined);
  return (
    <>
      <Formulario
        erro={erro && !['nome', 'telefone', 'documento'].includes(erro.field ?? '') ? erro.message : undefined}
        saida={erro?.code === 'FORNECEDOR_MUDOU' && verComoFicou && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
        botao="Salvar"
        enviando={enviando}
        esperando={recarga.enviando}
        travado={ligar.enviando}
        onEnviar={aoEnviar}
      >
        <Campo
          ref={campoNome}
          rotulo="Nome do fornecedor"
          name="nome"
          autoComplete="off"
          maxLength={80}
          value={nome}
          onChange={(event) => setNome(event.target.value)}
          erro={erroDe('nome')}
        />
        <Campo
          ref={campoTelefone}
          rotulo="Telefone (opcional)"
          type="tel"
          name="telefone"
          autoComplete="off"
          value={telefone}
          onChange={(event) => setTelefone(event.target.value)}
          erro={erroDe('telefone')}
        />
        <CampoDocumento ref={campoDocumento} valor={documento} onMudar={setDocumento} erro={erroDe('documento')} />
      </Formulario>
      {fornecedor && (
        <LigarDesligar
          ativo={fornecedor.ativo}
          coisa="fornecedor"
          genero="o"
          nome={fornecedor.nome}
          explicacao="Ele sai das opções para novos lançamentos, e as pessoas dele deixam de entrar agora. O que já foi lançado e o que falta pagar continuam. Você pode reativar quando quiser."
          envio={ligar}
          travado={enviando || recarga.enviando}
          mudar={(ativo) => ligarFornecedor(fornecedor.id, ativo)}
        />
      )}
    </>
  );
}
