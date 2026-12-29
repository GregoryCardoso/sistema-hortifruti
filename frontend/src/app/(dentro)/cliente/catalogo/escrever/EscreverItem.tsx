'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { Carregando } from '@/components/Consulta';
import Quantidade, { irParaQuantidadeErrada } from '@/components/Quantidade';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import Selecao from '@/components/ui/Selecao';
import { BUSCA_DO_CATALOGO } from '@/lib/catalogo';
import { useEnvio } from '@/lib/envio';
import { useAviso, useMemoria } from '@/lib/memoria';
import { useUnidadesParaPedir } from '@/lib/pedidos';
import { lerQuantidade } from '@/lib/quantidade';
import { useRascunho } from '@/lib/rascunho';
import { useQuemEntrou } from '@/lib/sessao';
import { CATALOGO } from '@/lib/telas';
import type { UnidadeParaPedir } from '@/types/api';
import styles from './EscreverItem.module.css';

const MAXIMO_DO_NOME = 80;
// O que a API recusaria ao enviar, quando já não daria para saber qual item está errado.
const temLetra = (texto: string) => /[\p{L}\p{N}]/u.test(texto);
const emUmaLinha = (texto: string) => texto.trim().replace(/\s+/g, ' ');

// Nada é enviado daqui: o item entra no pedido que está sendo montado.
function FormularioDoItem({ usuarioId, unidades }: { usuarioId: string; unidades: UnidadeParaPedir[] }) {
  const router = useRouter();
  const { avisar } = useAviso();
  const { escrever } = useRascunho(usuarioId);
  const [busca, setBusca] = useMemoria(BUSCA_DO_CATALOGO, '');
  const [nome, setNome] = useState(() => busca.trim().slice(0, MAXIMO_DO_NOME));
  const [unidadeId, setUnidadeId] = useState('');
  const [quantidade, setQuantidade] = useState(1);
  const [errada, setErrada] = useState<string | null>(null);
  const [observacao, setObservacao] = useState('');
  const [conferiu, setConferiu] = useState(false);
  // Segura o segundo toque até a tela trocar.
  const { enviando, enviar } = useEnvio();
  const campoNome = useRef<HTMLInputElement>(null);
  const campoUnidade = useRef<HTMLSelectElement>(null);

  const unidade = unidades.find((u) => u.id === unidadeId);

  // O que estava errado em uma unidade pode servir na outra. A quantidade que vale é sempre a que está escrita.
  function trocarUnidade(id: string) {
    setUnidadeId(id);
    const nova = unidades.find((u) => u.id === id);
    const lida = errada === null || !nova ? null : lerQuantidade(errada, nova.aceitaFracao);
    if (lida === null) return;
    setQuantidade(lida);
    setErrada(null);
  }

  function aoColocar() {
    setConferiu(true);
    if (!temLetra(nome)) return campoNome.current?.focus();
    if (!unidade) return campoUnidade.current?.focus();
    if (irParaQuantidadeErrada()) return;
    void enviar(async () => {
      const limpo = emUmaLinha(nome);
      escrever({ nome: limpo, unidadeId: unidade.id, unidade: unidade.nome, aceitaFracao: unidade.aceitaFracao, quantidade, observacao: emUmaLinha(observacao) });
      setBusca('');
      avisar({ texto: `${limpo} entrou no pedido.`, tela: CATALOGO });
      router.replace(CATALOGO);
    });
  }

  return (
    <Formulario botao="Colocar no pedido" enviando={enviando} onEnviar={aoColocar}>
      <p>Vamos conferir se temos. A resposta aparece no seu pedido.</p>
      <Campo
        ref={campoNome}
        rotulo="Nome do produto"
        name="nome"
        autoComplete="off"
        maxLength={MAXIMO_DO_NOME}
        value={nome}
        onChange={(event) => setNome(event.target.value)}
        erro={conferiu && !temLetra(nome) ? 'Escreva o nome do produto.' : undefined}
      />
      <Selecao
        ref={campoUnidade}
        rotulo="Unidade"
        name="unidade"
        value={unidade?.id ?? ''}
        onChange={(event) => trocarUnidade(event.target.value)}
        erro={conferiu && !unidade ? 'Escolha a unidade.' : undefined}
      >
        {!unidade && (
          <option value="" disabled>
            Escolha a unidade
          </option>
        )}
        {unidades.map(({ id, nome: opcao }) => (
          <option key={id} value={id}>
            {opcao}
          </option>
        ))}
      </Selecao>
      <div>
        <p className={styles.rotulo}>Quantidade</p>
        {/* A chave recomeça o campo ao trocar de unidade, para conferir de novo. Sem unidade, ainda não há o que recusar. */}
        <Quantidade
          key={unidadeId}
          nome={emUmaLinha(nome) || 'produto'}
          aceitaFracao={unidade?.aceitaFracao ?? true}
          valor={quantidade}
          onMudar={(nova) => nova !== null && setQuantidade(nova)}
          errado={errada ?? undefined}
          onErrado={setErrada}
        />
      </div>
      <Campo
        rotulo="Observação (opcional)"
        name="observacao"
        autoComplete="off"
        maxLength={200}
        value={observacao}
        onChange={(event) => setObservacao(event.target.value)}
      />
    </Formulario>
  );
}

function EscreverDe({ usuarioId }: { usuarioId: string }) {
  const { data: unidades, errorUpdateCount: falhas } = useUnidadesParaPedir();
  if (unidades) return <FormularioDoItem usuarioId={usuarioId} unidades={unidades} />;
  return falhas > 0 ? <p className={styles.falta}>Para escolher a unidade, conecte à internet.</p> : <Carregando />;
}

export default function EscreverItem() {
  const { usuario } = useQuemEntrou();
  return usuario ? <EscreverDe key={usuario.id} usuarioId={usuario.id} /> : null;
}
