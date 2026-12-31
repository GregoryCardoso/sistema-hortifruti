'use client';

import { useSearchParams } from 'next/navigation';
import { useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Confirmacao from '@/components/Confirmacao';
import { NaoEncontrado } from '@/components/Consulta';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import { reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { dividir, divisaoEmTexto, MUDA_COM_PAGAMENTO, somar } from '@/lib/recebimentos';
import { RECEBER, telaDeReceber } from '@/lib/telas';
import { useUmaVez } from '@/lib/umaVez';
import { usarCredito } from '@/services/api';
import type { AReceber } from '@/types/api';
import styles from '../../mais/fornecedores/Fornecedor.module.css';
import { AbrirCliente, EscolherNotas, SeMudou, useNotasMarcadas } from '../EscolherNotas';

// Não se digita valor: usa o que couber nas notas marcadas (RN28).
function FormularioDoCredito({ cliente: { id: clienteId, nome, notas }, credito, buscarDeNovo }: { cliente: AReceber; credito: number; buscarDeNovo: () => Promise<void> }) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: RECEBER, muda: MUDA_COM_PAGAMENTO });
  const umaVez = useUmaVez(MUDA_COM_PAGAMENTO);
  const { marcadas, marcar } = useNotasMarcadas(notas, null);
  const [semNota, setSemNota] = useState(false);
  const usado = Math.min(credito, somar(marcadas));
  const { partes } = dividir(credito, marcadas);

  const usar = () =>
    void gravar({
      acao: () =>
        umaVez((id) => usarCredito({ id, clienteId, creditoVistoCentavos: credito, notas: marcadas.map((nota) => ({ id: nota.id, saldoVistoCentavos: nota.saldoCentavos })) }), {
          naTela: 'Tente de novo: não vai usar duas vezes.',
          fora: `Sem resposta do sistema. O crédito de ${nome} pode ter sido usado. Confira em Receber.`,
          ja: 'O crédito pode já ter sido usado. Volte e confira antes de tentar de novo.',
        }),
      aviso: ({ uso }) => `Crédito usado em ${nome}: ${reais(uso.notas.reduce((soma, { valorCentavos }) => soma + valorCentavos, 0))}.`,
      sujeito: `O crédito de ${nome}`,
      feito: 'usado',
    });

  return (
    <>
      <div className={styles.tela}>
        <div className={styles.dados}>
          <h2 className={styles.titulo}>{nome}</h2>
          <p>{`Crédito ${reais(credito)}`}</p>
        </div>
        <SeMudou erro={erro} buscar={async () => { await buscarDeNovo(); limparErro(); }} />
        <EscolherNotas notas={notas} marcadas={marcadas} partes={partes} marcar={(ids) => { marcar(ids); setSemNota(false); limparErro(); }} />
        {semNota && <div role="alert"><ErroDoCampo>Marque ao menos uma nota.</ErroDoCampo></div>}
      </div>
      <AcaoDaTela>
        <Confirmacao
          gatilho={usado > 0 ? `Usar ${reais(usado)} de crédito` : 'Usar crédito'}
          variante="principal"
          pergunta={`Usar ${reais(usado)} de crédito em ${nome}?`}
          explicacao={divisaoEmTexto(marcadas.flatMap(({ id, numero }) => (partes.has(id) ? [{ numero, valorCentavos: partes.get(id)! }] : [])))}
          acao="Usar crédito"
          enviando={enviando}
          erro={erro?.message}
          onAbrir={() => {
            limparErro();
            setSemNota(marcadas.length === 0);
            return marcadas.length > 0;
          }}
          onConfirmar={usar}
        />
      </AcaoDaTela>
    </>
  );
}

export default function UsarCredito() {
  const id = useSearchParams().get('cliente');
  return (
    <AbrirCliente key={id} achar={(cliente) => cliente.id === id}>
      {(cliente, buscarDeNovo) =>
        cliente.creditoCentavos ? (
          <FormularioDoCredito cliente={cliente} credito={cliente.creditoCentavos} buscarDeNovo={buscarDeNovo} />
        ) : (
          <NaoEncontrado texto="Este cliente não tem crédito." caminho={telaDeReceber(cliente.id)} acao="Receber do cliente" />
        )
      }
    </AbrirCliente>
  );
}
