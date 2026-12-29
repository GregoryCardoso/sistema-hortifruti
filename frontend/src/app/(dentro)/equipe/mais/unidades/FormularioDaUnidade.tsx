'use client';

import { useEffect, useRef, useState } from 'react';
import LigarDesligar from '@/components/LigarDesligar';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import { ACEITA_QUEBRADA, MUDA_COM_UNIDADE } from '@/lib/catalogo';
import { useGravacao } from '@/lib/envio';
import { UNIDADES } from '@/lib/telas';
import { alterarUnidade, criarUnidade } from '@/services/api';
import type { Unidade } from '@/types/api';

const NOME_ANTIGO = 'Pedidos e notas que já existem continuam com o nome antigo.';
const GRAVACAO = { lista: UNIDADES, muda: MUDA_COM_UNIDADE };

// Sem `unidade`, cria uma nova.
export default function FormularioDaUnidade({ unidade }: { unidade?: Unidade }) {
  const { enviando, erro, gravar } = useGravacao(GRAVACAO);
  const ligar = useGravacao(GRAVACAO);
  const [nome, setNome] = useState(unidade?.nome ?? '');
  const campoNome = useRef<HTMLInputElement>(null);
  const erroDoNome = erro?.field === 'nome' ? erro.message : undefined;

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'nome') campoNome.current?.focus();
  }, [erro]);

  return (
    <>
      <Formulario
        erro={erro && !erroDoNome ? erro.message : undefined}
        botao="Salvar"
        enviando={enviando}
        travado={ligar.enviando}
        onEnviar={() =>
          gravar({
            acao: () => (unidade ? alterarUnidade(unidade.id, { nome }) : criarUnidade(nome)),
            aviso: 'Unidade salva.',
            sujeito: `A unidade ${nome.trim()}`.trim(),
            feito: 'salva',
          })
        }
      >
        <Campo
          ref={campoNome}
          rotulo="Nome da unidade"
          name="nome"
          autoComplete="off"
          maxLength={30}
          value={nome}
          onChange={(event) => setNome(event.target.value)}
          erro={erroDoNome}
          dica={unidade && (unidade.aceitaFracao ? `${NOME_ANTIGO} Use só para quilo, mesmo se mudar o nome.` : NOME_ANTIGO)}
        />
        {unidade?.aceitaFracao && <p>{ACEITA_QUEBRADA}</p>}
      </Formulario>
      {unidade && (
        <LigarDesligar
          ativo={unidade.ativo}
          coisa="unidade"
          genero="a"
          nome={unidade.nome}
          explicacao="Ela sai das opções ao cadastrar produtos. Você pode reativar quando quiser."
          envio={ligar}
          travado={enviando}
          mudar={(ativo) => alterarUnidade(unidade.id, { ativo })}
        />
      )}
    </>
  );
}
