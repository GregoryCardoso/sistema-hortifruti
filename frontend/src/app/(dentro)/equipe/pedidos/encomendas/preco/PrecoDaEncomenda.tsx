'use client';

import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import { diaDoInstante, diaEMes } from '@/lib/datas';
import { lerPreco, mostrarPreco, reais } from '@/lib/dinheiro';
import { emTexto, encomendaEncerrou, MUDA_COM_ENCOMENDA, precoPorUnidade } from '@/lib/encomendas';
import { useGravacao } from '@/lib/envio';
import { verEncomenda } from '@/lib/telas';
import { ApiRequestError, definirPrecoDaEncomenda } from '@/services/api';
import type { EncomendaCompleta } from '@/types/api';
import styles from '../Encomendas.module.css';
import { EncomendaNaoEncontrada, SoAChegar, VerEncomenda } from '../Partes';

function FormularioDoPreco({ encomenda, buscarDeNovo }: { encomenda: EncomendaCompleta; buscarDeNovo: () => void }) {
  const { id, unidade, precoCentavos, precosAnteriores } = encomenda;
  const [texto, setTexto] = useState('');
  const [conferiu, setConferiu] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: verEncomenda(id), muda: MUDA_COM_ENCOMENDA });
  const lido = lerPreco(texto);
  const doCampo = erro?.field === 'precoCentavos' ? erro.message : undefined;

  useEffect(() => {
    if (erro?.field === 'precoCentavos') campo.current?.focus();
  }, [erro]);

  async function salvar(centavos: number) {
    try {
      await definirPrecoDaEncomenda(id, { precoCentavos: centavos, ...(precoCentavos !== null && { vistoCentavos: precoCentavos }) });
    } catch (err) {
      // Outra pessoa mudou. O preço de agora aparece em cima, e o digitado continua.
      if (err instanceof ApiRequestError && err.code === 'PRECO_JA_MUDOU') buscarDeNovo();
      throw err;
    }
  }

  function aoSalvar() {
    setConferiu(true);
    if ('erro' in lido) return campo.current?.focus();
    void gravar({ acao: () => salvar(lido.centavos), aviso: 'Preço salvo.', sujeito: `O preço de ${emTexto(encomenda)},`, feito: 'salvo' });
  }

  return (
    <Formulario
      erro={erro && !doCampo ? erro.message : undefined}
      saida={encomendaEncerrou(erro) && <VerEncomenda id={id} />}
      botao="Salvar"
      enviando={enviando}
      onEnviar={aoSalvar}
    >
      <div className={styles.dados}>
        <h2 className={styles.titulo}>{emTexto(encomenda)}</h2>
        <p>{precoCentavos === null ? 'Ainda sem preço.' : `Agora: ${precoPorUnidade(encomenda)}`}</p>
      </div>
      <Campo
        ref={campo}
        rotulo={`Preço de 1 ${unidade}, em R$`}
        name="preco"
        inputMode="decimal"
        autoComplete="off"
        maxLength={12}
        dica="Vale para o que chegar daqui em diante."
        value={texto}
        onChange={(event) => {
          setTexto(event.target.value);
          setConferiu(false);
          limparErro();
        }}
        onBlur={() => 'centavos' in lido && setTexto(mostrarPreco(lido.centavos))}
        erro={doCampo ?? (conferiu && 'erro' in lido ? lido.erro : undefined)}
      />
      {precosAnteriores.length > 0 && (
        <ul className={styles.chegadas}>
          {precosAnteriores.map(({ precoCentavos: antes, em }) => (
            <li key={em}>{`Antes: ${reais(antes)}, até ${diaEMes(diaDoInstante(em))}`}</li>
          ))}
        </ul>
      )}
    </Formulario>
  );
}

export default function PrecoDaEncomenda() {
  const id = useSearchParams().get('encomenda');
  return id ? <SoAChegar key={id} id={id}>{(encomenda, buscarDeNovo) => <FormularioDoPreco {...{ encomenda, buscarDeNovo }} />}</SoAChegar> : <EncomendaNaoEncontrada />;
}
