'use client';

import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import Consulta, { NaoEncontrado } from '@/components/Consulta';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import { SO_AO_ABRIR } from '@/lib/catalogo';
import { diaDaSemana } from '@/lib/datas';
import { lerPreco, mostrarPreco, reais } from '@/lib/dinheiro';
import { useGravacao } from '@/lib/envio';
import { MUDA_COM_ITEM_RESOLVIDO, numeroDaNota } from '@/lib/pedidos';
import { mostrarQuantidade, subtotal } from '@/lib/quantidade';
import { PRECOS } from '@/lib/telas';
import { definirPrecoDoItem, verPrecos } from '@/services/api';
import type { ItemAvulso } from '@/types/api';
import styles from '../Precos.module.css';

function FormularioDoPreco({ item }: { item: ItemAvulso }) {
  const { id, nome, quantidade, unidade, cliente, dataEntrega, notaNumero, observacao } = item;
  const [texto, setTexto] = useState('');
  const [conferiu, setConferiu] = useState(false);
  const campo = useRef<HTMLInputElement>(null);
  const { enviando, erro, limparErro, gravar } = useGravacao({ lista: PRECOS, muda: MUDA_COM_ITEM_RESOLVIDO });
  const lido = lerPreco(texto);
  const doCampo = erro?.field === 'valorCentavos' ? erro.message : undefined;

  useEffect(() => {
    if (erro?.field === 'valorCentavos') campo.current?.focus();
  }, [erro]);

  function aoSalvar() {
    setConferiu(true);
    if ('erro' in lido) return campo.current?.focus();
    void gravar({ acao: () => definirPrecoDoItem(id, lido.centavos), aviso: 'Preço salvo.', sujeito: `O preço de ${nome}`, feito: 'salvo' });
  }

  return (
    <Formulario erro={erro && !doCampo ? erro.message : undefined} botao="Salvar" enviando={enviando} onEnviar={aoSalvar}>
      <div className={styles.dados}>
        <h2 className={styles.titulo}>{nome}</h2>
        <p>{`${mostrarQuantidade(quantidade)} ${unidade}`}</p>
        {observacao && <p>{`Observação: ${observacao}`}</p>}
        <p>{cliente}</p>
        <p>{`Entrega ${diaDaSemana(dataEntrega)}`}</p>
        <p>{numeroDaNota(notaNumero)}</p>
      </div>
      <Campo
        ref={campo}
        rotulo={`Preço de 1 ${unidade}, em R$`}
        name="preco"
        inputMode="decimal"
        autoComplete="off"
        maxLength={12}
        value={texto}
        onChange={(event) => {
          setTexto(event.target.value);
          setConferiu(false);
          limparErro();
        }}
        onBlur={() => 'centavos' in lido && setTexto(mostrarPreco(lido.centavos))}
        erro={doCampo ?? (conferiu && 'erro' in lido ? lido.erro : undefined)}
      />
      {'centavos' in lido && <p className={styles.total}>{`Total ${reais(subtotal(quantidade, lido.centavos))}`}</p>}
    </Formulario>
  );
}

const JaSaiu = () => <NaoEncontrado texto="Este item já tem preço ou saiu do pedido." caminho={PRECOS} acao="Ver preços do dia" />;

function Aberto({ id }: { id: string }) {
  const consulta = useQuery({
    queryKey: ['preco-do-item', id],
    // São poucos: não há rota para um só.
    queryFn: async ({ signal }) => (await verPrecos(signal)).avulsos.find((item) => item.id === id) ?? null,
    ...SO_AO_ABRIR,
  });
  return (
    <Consulta consulta={consulta} avisarAntiga={false}>
      {(item) => (item ? <FormularioDoPreco item={item} /> : <JaSaiu />)}
    </Consulta>
  );
}

export default function PrecoDoItem() {
  const id = useSearchParams().get('id');
  return id ? <Aberto key={id} id={id} /> : <JaSaiu />;
}
