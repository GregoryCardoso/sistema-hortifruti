'use client';

import { useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import Button from '@/components/ui/Button';
import Formulario from '@/components/ui/Formulario';
import Marcar from '@/components/ui/Marcar';
import { MUDA_COM_ENTREGA, porDia, useParaSair } from '@/lib/entregas';
import { useGravacao } from '@/lib/envio';
import { numeroDaNota } from '@/lib/pedidos';
import { ENTREGAS } from '@/lib/telas';
import { ApiRequestError, sairParaARota } from '@/services/api';
import type { Entregas } from '@/types/api';
import styles from '../Entregas.module.css';

const quantasNotas = (quantas: number) => (quantas === 1 ? '1 nota' : `${quantas} notas`);
const mudouALista = (err: unknown) => err instanceof ApiRequestError && ['NOTA_NAO_SAI', 'NOTA_NAO_ENCONTRADA'].includes(err.code);

function FormularioDeSaida({ entregas, buscarDeNovo }: { entregas: Entregas; buscarDeNovo: () => Promise<unknown> }) {
  const { hoje, paraSair } = entregas;
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: ENTREGAS, muda: MUDA_COM_ENTREGA });
  const [escolhidas, setEscolhidas] = useState<ReadonlySet<string>>(new Set());
  const [semMarca, setSemMarca] = useState(false);
  // A que não está mais na lista perde a marca; as outras continuam marcadas.
  const marcadas = paraSair.filter(({ id }) => escolhidas.has(id)).map(({ id }) => id);
  const deHoje = paraSair.filter(({ dataEntrega }) => dataEntrega === hoje);

  function escolher(ids: Iterable<string>) {
    setEscolhidas(new Set(ids));
    setSemMarca(false);
    limparErro();
  }

  function aoEnviar() {
    limparErro();
    setSemMarca(marcadas.length === 0);
    if (marcadas.length === 0) return;
    const quantas = marcadas.length;
    // As marcadas estão todas em rota, também se a resposta de um envio anterior se perdeu.
    const texto = `${quantasNotas(quantas)} ${quantas === 1 ? 'saiu' : 'saíram'} para a rota.`;
    void gravar({
      acao: async () => {
        try {
          return await sairParaARota(marcadas);
        } catch (err) {
          if (mudouALista(err)) await buscarDeNovo();
          throw err;
        }
      },
      aviso: texto,
      avisoDeFora: () => texto,
      sujeito: 'A saída para a rota',
      feito: 'gravada',
    });
  }

  if (paraSair.length === 0 && !erro) return <NaoEncontrado texto="Nenhuma nota emitida para sair." caminho={ENTREGAS} acao="Ver entregas" />;
  return (
    <Formulario
      erro={semMarca ? 'Marque ao menos uma nota.' : erro?.message}
      botao={marcadas.length === 0 ? 'Sair para a rota' : `Sair com ${quantasNotas(marcadas.length)}`}
      botaoPreso
      enviando={enviando}
      onEnviar={aoEnviar}
    >
      <p>Marque o que está no caminhão.</p>
      {deHoje.length > 1 && (
        <Button variant="secundaria" onClick={() => escolher([...marcadas, ...deHoje.map(({ id }) => id)])}>
          Marcar todas de hoje
        </Button>
      )}
      {porDia(paraSair, entregas).map(({ titulo, notas }) => (
        <fieldset key={titulo} className={styles.grupo}>
          <legend className={styles.dia}>{titulo}</legend>
          {notas.map(({ id, cliente, numero, endereco }) => (
            <Marcar
              key={id}
              rotulo={cliente}
              dica={`${numeroDaNota(numero)}, ${endereco}`}
              checked={escolhidas.has(id)}
              onChange={(event) => escolher(event.target.checked ? [...marcadas, id] : marcadas.filter((marcada) => marcada !== id))}
            />
          ))}
        </fieldset>
      ))}
    </Formulario>
  );
}

export default function SairParaARota() {
  const consulta = useParaSair();
  return (
    <Consulta consulta={consulta} avisarAntiga={false} textoSemInternet="Para marcar a saída, é preciso internet.">
      {(entregas) => <FormularioDeSaida entregas={entregas} buscarDeNovo={consulta.refetch} />}
    </Consulta>
  );
}
