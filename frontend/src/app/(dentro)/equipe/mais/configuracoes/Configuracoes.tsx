'use client';

import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import Consulta from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import Selecao from '@/components/ui/Selecao';
import VerComoFicou from '@/components/VerComoFicou';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { diaDaSemana } from '@/lib/datas';
import { useEnvio, useGravacao } from '@/lib/envio';
import { MAIS } from '@/lib/telas';
import { alterarConfiguracao, buscarConfiguracao } from '@/services/api';
import type { Configuracao } from '@/types/api';
import fornecedor from '../fornecedores/Fornecedor.module.css';

const CONFIGURACAO = ['configuracao'];
const quando = (dias: number) => (dias === 0 ? 'No dia da entrega' : dias === 1 ? 'No dia anterior' : `${dias} dias antes`);

// "Para entrega no sábado, 02/01, o cliente pede até sexta, 01/01, às 18:00." Os dias vêm prontos da API.
function frase({ entrega, pedirAte }: Configuracao['exemplos'][number], hora: string): string {
  const dia = diaDaSemana(entrega);
  return `Para entrega ${/^(sábado|domingo)/.test(dia) ? 'no' : 'na'} ${dia}, o cliente pede até ${diaDaSemana(pedirAte)}, ${hora.startsWith('01') ? 'à' : 'às'} ${hora}.`;
}

type Props = { configuracao: Configuracao; verComoFicou: () => Promise<void> };

function HorarioLimite({ configuracao: { limiteDiasAntes, limiteHora, versao, exemplos }, verComoFicou }: Props) {
  const { enviando, erro, gravar } = useGravacao({ lista: MAIS, muda: [CONFIGURACAO] });
  const recarga = useEnvio();
  const [dias, setDias] = useState(limiteDiasAntes);
  const [hora, setHora] = useState(limiteHora);
  const campoDias = useRef<HTMLSelectElement>(null);
  const campoHora = useRef<HTMLInputElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'limiteDiasAntes') campoDias.current?.focus();
    if (erro?.field === 'limiteHora') campoHora.current?.focus();
  }, [erro]);

  function aoEnviar() {
    recarga.limparErro();
    void gravar({
      acao: () => alterarConfiguracao({ limiteDiasAntes: dias, limiteHora: hora, versao }),
      aviso: 'Horário limite salvo.',
      sujeito: 'O horário limite',
      feito: 'salvo',
    });
  }

  const erroDe = (campo: string) => (erro?.field === campo ? erro.message : undefined);
  const exemplo = exemplos.find(({ diasAntes }) => diasAntes === dias);
  return (
    <Formulario
      erro={erro && !['limiteDiasAntes', 'limiteHora'].includes(erro.field ?? '') ? erro.message : undefined}
      saida={erro?.code === 'CONFIGURACAO_MUDOU' && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
      botao="Salvar"
      enviando={enviando}
      esperando={recarga.enviando}
      onEnviar={aoEnviar}
    >
      <h2 className={fornecedor.titulo}>Até quando o cliente pode pedir</h2>
      <Campo ref={campoHora} rotulo="Hora" name="limiteHora" type="time" value={hora} onChange={(event) => setHora(event.target.value)} erro={erroDe('limiteHora')} />
      <Selecao ref={campoDias} rotulo="Quando" name="limiteDiasAntes" value={dias} onChange={(event) => setDias(Number(event.target.value))} erro={erroDe('limiteDiasAntes')}>
        {exemplos.map(({ diasAntes }) => (
          <option key={diasAntes} value={diasAntes}>
            {quando(diasAntes)}
          </option>
        ))}
      </Selecao>
      <p role="status" className={fornecedor.nome}>
        {exemplo && hora && frase(exemplo, hora)}
      </p>
      <p className={fornecedor.suave}>Depois desse horário, ele também não muda nem cancela o pedido. Vale assim que você salvar. A equipe não tem horário limite.</p>
    </Formulario>
  );
}

export default function Configuracoes() {
  const consulta = useQuery({ queryKey: CONFIGURACAO, queryFn: ({ signal }) => buscarConfiguracao(signal), ...SO_AO_ABRIR });
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(configuracao) => (
        // A chave recomeça o formulário quando "Ver como ficou" traz o que foi salvo.
        <HorarioLimite key={consulta.dataUpdatedAt} configuracao={configuracao} verComoFicou={async () => void (await consulta.refetch({ throwOnError: true }))} />
      )}
    </Consulta>
  );
}
