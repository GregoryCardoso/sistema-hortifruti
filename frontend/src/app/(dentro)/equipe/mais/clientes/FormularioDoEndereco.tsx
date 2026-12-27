'use client';

import { useEffect, useRef, useState } from 'react';
import LigarDesligar from '@/components/LigarDesligar';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import VerComoFicou from '@/components/VerComoFicou';
import { MUDA_COM_CLIENTE } from '@/lib/cadastros';
import { useEnvio, useGravacao } from '@/lib/envio';
import { verCliente } from '@/lib/telas';
import { alterarEndereco, criarEndereco, ligarEndereco } from '@/services/api';
import type { Endereco } from '@/types/api';

const DICA = 'Rua, número, bairro e cidade.';
const DICA_AO_EDITAR = 'Use para corrigir. Se o lugar mudou, cadastre outro endereço e desative este.';

type Props = { clienteId: string; endereco?: Endereco; verComoFicou?: () => Promise<void> };

// Sem `endereco`, cria um novo. Termina sempre na tela do cliente.
export default function FormularioDoEndereco({ clienteId, endereco, verComoFicou }: Props) {
  const gravacao = { lista: verCliente(clienteId), muda: MUDA_COM_CLIENTE };
  const { enviando, erro, gravar } = useGravacao(gravacao);
  const ligar = useGravacao(gravacao);
  const recarga = useEnvio();
  const [descricao, setDescricao] = useState(endereco?.descricao ?? '');
  const [referencia, setReferencia] = useState(endereco?.referencia ?? '');
  const campoDescricao = useRef<HTMLInputElement>(null);
  const campoReferencia = useRef<HTMLInputElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'descricao') campoDescricao.current?.focus();
    if (erro?.field === 'referencia') campoReferencia.current?.focus();
  }, [erro]);

  function aoEnviar() {
    recarga.limparErro();
    const dados = { descricao, referencia };
    void gravar({
      acao: () => (endereco ? alterarEndereco(clienteId, endereco.id, { ...dados, versao: endereco.versao }) : criarEndereco(clienteId, dados)),
      aviso: 'Endereço salvo.',
      sujeito: `O endereço ${descricao.trim()}`.trim(),
      feito: 'salvo',
    });
  }

  const erroDe = (campo: string) => (erro?.field === campo ? erro.message : undefined);
  return (
    <>
      <Formulario
        erro={erro && !['descricao', 'referencia'].includes(erro.field ?? '') ? erro.message : undefined}
        saida={erro?.code === 'ENDERECO_MUDOU' && verComoFicou && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
        botao="Salvar"
        enviando={enviando}
        esperando={recarga.enviando}
        travado={ligar.enviando}
        onEnviar={aoEnviar}
      >
        <Campo
          ref={campoDescricao}
          rotulo="Endereço"
          name="descricao"
          autoComplete="off"
          maxLength={160}
          value={descricao}
          onChange={(event) => setDescricao(event.target.value)}
          erro={erroDe('descricao')}
          dica={endereco ? DICA_AO_EDITAR : DICA}
        />
        <Campo
          ref={campoReferencia}
          rotulo="Ponto de referência (opcional)"
          name="referencia"
          autoComplete="off"
          maxLength={120}
          value={referencia}
          onChange={(event) => setReferencia(event.target.value)}
          erro={erroDe('referencia')}
        />
      </Formulario>
      {endereco && (
        <LigarDesligar
          ativo={endereco.ativo}
          coisa="endereço"
          genero="o"
          nome={endereco.descricao}
          explicacao="Ele sai das opções para novos pedidos. Entregas já marcadas continuam. Você pode reativar quando quiser."
          envio={ligar}
          travado={enviando || recarga.enviando}
          mudar={(ativo) => ligarEndereco(clienteId, endereco.id, ativo)}
        />
      )}
    </>
  );
}
