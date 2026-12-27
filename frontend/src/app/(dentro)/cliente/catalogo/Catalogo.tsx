'use client';

import { useState } from 'react';
import { Cartoes } from '@/components/Cartao';
import Consulta from '@/components/Consulta';
import Foto from '@/components/Foto';
import Campo from '@/components/ui/Campo';
import Selecao from '@/components/ui/Selecao';
import { combina } from '@/lib/busca';
import { useCatalogo } from '@/lib/catalogo';
import { diaEHora } from '@/lib/datas';
import { reais } from '@/lib/dinheiro';
import { useMemoria } from '@/lib/memoria';
import { useQuemEntrou } from '@/lib/sessao';
import type { ProdutoDoCatalogo } from '@/types/api';
import styles from './Catalogo.module.css';

const TODAS = '';

function Produto({ produto: { nome, fotoUrl, disponivel, unidades } }: { produto: ProdutoDoCatalogo }) {
  return (
    <li className={styles.cartao}>
      <div className={styles.topo}>
        <Foto url={fotoUrl} />
        <div className={styles.nome}>
          <h2 className={styles.titulo}>{nome}</h2>
          {!disponivel && <p className={styles.etiqueta}>Em falta</p>}
        </div>
      </div>
      {unidades.map(({ produtoUnidadeId, nome: unidade, conteudo, precoCentavos }) => (
        <p key={produtoUnidadeId} className={styles.unidade}>
          <span>{conteudo ? `${unidade} (${conteudo})` : unidade}</span>{' '}
          <span className={precoCentavos === null ? styles.semPreco : styles.preco}>
            {precoCentavos === null ? 'Preço a confirmar' : reais(precoCentavos)}
          </span>
        </p>
      ))}
    </li>
  );
}

// A memória avisa a tela com um pequeno atraso, e o cursor pularia para o fim. Por isso o campo tem o próprio valor.
function useFiltro(nome: string) {
  const [guardado, guardar] = useMemoria(nome, '');
  const [valor, setValor] = useState(guardado);
  const mudar = (novo: string) => {
    setValor(novo);
    guardar(novo);
  };
  return [valor, mudar] as const;
}

function CatalogoComBusca({ produtos }: { produtos: ProdutoDoCatalogo[] }) {
  const [busca, setBusca] = useFiltro('busca-do-catalogo');
  const [escolhida, setEscolhida] = useFiltro('categoria-do-catalogo');
  if (produtos.length === 0) return <p className={styles.vazia}>Nenhum produto no catálogo.</p>;

  const categorias = [...new Set(produtos.flatMap(({ categoria }) => categoria ?? []))].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  // A categoria escolhida pode sumir quando o catálogo se atualiza.
  const categoria = categorias.includes(escolhida) ? escolhida : TODAS;
  const achados = produtos.filter((p) => (categoria === TODAS || p.categoria === categoria) && combina(busca, p.nome, p.categoria));
  return (
    <div className={styles.catalogo}>
      <Campo
        rotulo="Buscar produto"
        type="search"
        name="busca"
        autoComplete="off"
        enterKeyHint="search"
        value={busca}
        onChange={(event) => setBusca(event.target.value)}
      />
      {categorias.length > 0 && (
        <Selecao rotulo="Categoria" name="categoria" value={categoria} onChange={(event) => setEscolhida(event.target.value)}>
          <option value={TODAS}>Todas</option>
          {categorias.map((nome) => (
            <option key={nome} value={nome}>
              {nome}
            </option>
          ))}
        </Selecao>
      )}
      {achados.length === 0 ? (
        <p className={styles.vazia}>{`Nenhum produto encontrado para “${busca.trim()}”.`}</p>
      ) : (
        <Cartoes>
          {achados.map((produto) => (
            <Produto key={produto.id} produto={produto} />
          ))}
        </Cartoes>
      )}
    </div>
  );
}

function CatalogoDe({ usuarioId }: { usuarioId: string }) {
  const consulta = useCatalogo(usuarioId);
  const quando = diaEHora(new Date(consulta.dataUpdatedAt).toISOString());
  return (
    <Consulta consulta={consulta} textoAntiga={`Não foi possível atualizar. Este catálogo é de ${quando}. Preços podem ter mudado.`}>
      {(produtos) => <CatalogoComBusca produtos={produtos} />}
    </Consulta>
  );
}

export default function Catalogo() {
  const { usuario } = useQuemEntrou();
  return usuario ? <CatalogoDe key={usuario.id} usuarioId={usuario.id} /> : null;
}
