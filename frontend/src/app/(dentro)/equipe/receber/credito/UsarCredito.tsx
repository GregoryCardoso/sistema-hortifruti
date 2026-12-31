'use client';

import { useSearchParams } from 'next/navigation';
import { useRef, useState } from 'react';
import AcaoDaTela from '@/components/AcaoDaTela';
import Confirmacao from '@/components/Confirmacao';
import { NaoEncontrado } from '@/components/Consulta';
import { reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { useFalhas } from '@/lib/memoria';
import { dividir, divisaoEmTexto, mesmaDivisao, MUDA_COM_PAGAMENTO, somar } from '@/lib/recebimentos';
import { RECEBER, telaDeReceber } from '@/lib/telas';
import { useUmaVez } from '@/lib/umaVez';
import { usarCredito } from '@/services/api';
import type { AReceber, NotaPaga } from '@/types/api';
import styles from '../../mais/fornecedores/Fornecedor.module.css';
import { AbrirCliente, erroDasMarcas, EscolherNotas, saldoMudou, SeMudou, useNotasMarcadas } from '../EscolherNotas';

// Não se digita valor: usa o que couber nas notas marcadas (RN28).
function FormularioDoCredito({ cliente: { id: clienteId, nome, notas }, credito, buscarDeNovo }: { cliente: AReceber; credito: number; buscarDeNovo: () => Promise<void> }) {
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: RECEBER, muda: MUDA_COM_PAGAMENTO });
  const umaVez = useUmaVez(MUDA_COM_PAGAMENTO);
  const { marcadas, marcar } = useNotasMarcadas(notas, null);
  const { avisarFalha } = useFalhas();
  const [erroNasNotas, setErroNasNotas] = useState('');
  const mudanca = useRef<HTMLDivElement>(null);
  const grupoDasNotas = useRef<HTMLFieldSetElement>(null);
  const usado = Math.min(credito, somar(marcadas));
  const { partes } = dividir(credito, marcadas);
  const divisao = marcadas.flatMap(({ id, numero }) => (partes.has(id) ? [{ numero, valorCentavos: partes.get(id)! }] : []));

  // Devolve em que notas entrou. `null` quando já há outro aviso.
  async function enviar(): Promise<NotaPaga[] | null> {
    const { uso, repetido } = await umaVez(
      (id) => usarCredito({ id, clienteId, creditoVistoCentavos: credito, notas: marcadas.map((nota) => ({ id: nota.id, saldoVistoCentavos: nota.saldoCentavos })) }),
      {
        naTela: 'Tente de novo: não vai usar duas vezes.',
        fora: `Sem resposta do sistema. O crédito de ${nome} pode ter sido usado. Confira em Receber.`,
        ja: 'O crédito pode já ter sido usado. Volte e confira antes de tentar de novo.',
      }
    );
    // Um envio anterior tinha chegado sem a resposta, com outras notas marcadas: vale o que chegou.
    if (!repetido || mesmaDivisao(uso.notas, divisao)) return uso.notas;
    avisarFalha(`O primeiro envio já tinha chegado. O crédito de ${nome} ficou assim: ${divisaoEmTexto(uso.notas)}`);
    return null;
  }

  const texto = (pagas: NotaPaga[] | null) => pagas && `Crédito usado em ${nome}: ${reais(pagas.reduce((soma, { valorCentavos }) => soma + valorCentavos, 0))}.`;
  const usar = () =>
    void gravar({
      acao: enviar,
      aviso: texto,
      avisoDeFora: texto,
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
        <SeMudou ref={mudanca} erro={erro} buscar={async () => { await buscarDeNovo(); limparErro(); }} />
        <EscolherNotas ref={grupoDasNotas} erro={erroNasNotas} notas={notas} marcadas={marcadas} partes={partes} marcar={(ids) => { marcar(ids); setErroNasNotas(''); limparErro(); }} />
      </div>
      <AcaoDaTela>
        <Confirmacao
          gatilho={usado > 0 ? `Usar ${reais(usado)} de crédito` : 'Usar crédito'}
          variante="principal"
          pergunta={`Usar ${reais(usado)} de crédito em ${nome}?`}
          explicacao={divisaoEmTexto(divisao)}
          acao="Usar crédito"
          enviando={enviando}
          erro={erro?.message}
          onAbrir={() => {
            if (saldoMudou(erro)) {
              mudanca.current?.focus();
              return false;
            }
            limparErro();
            const nasNotas = erroDasMarcas(marcadas);
            setErroNasNotas(nasNotas);
            if (nasNotas) grupoDasNotas.current?.focus();
            return !nasNotas;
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
