import Link from 'next/link';
import { useEffect, useId, useRef, useState, type Ref } from 'react';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import { combina } from '@/lib/busca';
import { FORNECEDORES } from '@/lib/telas';
import type { Papel } from '@/types/api';
import styles from '../Coleta.module.css';

export type FornecedorEscolhido = { id: string; nome: string };
type Props = {
  ref: Ref<HTMLFieldSetElement>;
  fornecedores: FornecedorEscolhido[];
  // Os usados hoje neste aparelho, do mais novo para o mais antigo.
  ultimos: string[];
  escolhido: FornecedorEscolhido | null;
  onEscolher: (fornecedor: FornecedorEscolhido) => void;
  papel: Papel;
  erro?: string;
};

// Os últimos em botões, e os demais pela busca. Nenhum vem escolhido, para não lançar no nome da lavoura anterior.
export default function DeQuem({ ref, fornecedores, ultimos, escolhido, onEscolher, papel, erro }: Props) {
  const id = useId();
  const opcoes = useRef<HTMLDivElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const [busca, setBusca] = useState('');
  const visiveis = ultimos.flatMap((ultimo) => fornecedores.find((f) => f.id === ultimo) ?? []);
  // O achado na busca entra nos botões. Continua mesmo se for desativado agora: a mercadoria já foi pega.
  if (escolhido && !visiveis.some((f) => f.id === escolhido.id)) visiveis.push(escolhido);
  const outros = fornecedores.filter((f) => !visiveis.some((v) => v.id === f.id));
  const [abriu, setAbriu] = useState(false);
  const buscando = outros.length > 0 && (abriu || visiveis.length === 0);
  const achados = outros.filter(({ nome }) => combina(busca, nome));

  // O botão tocado some, e o foco vai para o que apareceu no lugar.
  const focar = useRef<'busca' | 'escolhido' | null>(null);
  useEffect(() => {
    if (focar.current === 'busca') campo.current?.focus();
    if (focar.current === 'escolhido') opcoes.current?.querySelector<HTMLInputElement>('input:checked')?.focus();
    focar.current = null;
  }, [abriu, escolhido]);

  function escolherAchado(fornecedor: FornecedorEscolhido) {
    focar.current = 'escolhido';
    setAbriu(false);
    setBusca('');
    onEscolher(fornecedor);
  }

  const cadastrar = (
    <Link href={`${FORNECEDORES}novo/`} prefetch={false} className={styles.atalho}>
      Cadastrar fornecedor
    </Link>
  );
  return (
    <fieldset ref={ref} tabIndex={-1} className={styles.grupo} aria-describedby={erro ? id : undefined}>
      <legend>De quem</legend>
      {visiveis.length > 0 && (
        <div ref={opcoes} className={styles.opcoes}>
          {visiveis.map((fornecedor) => (
            <label key={fornecedor.id} className={styles.opcao}>
              <input type="radio" name="fornecedor" checked={escolhido?.id === fornecedor.id} onChange={() => onEscolher(fornecedor)} />
              <span>{fornecedor.nome}</span>
            </label>
          ))}
        </div>
      )}
      {outros.length > 0 && !buscando && (
        <Button
          variant="secundaria"
          onClick={() => {
            focar.current = 'busca';
            setAbriu(true);
          }}
        >
          Buscar outro fornecedor
        </Button>
      )}
      {buscando && (
        <>
          <Campo
            ref={campo}
            rotulo="Buscar fornecedor"
            type="search"
            name="busca-de-fornecedor"
            autoComplete="off"
            enterKeyHint="search"
            value={busca}
            onChange={(event) => setBusca(event.target.value)}
            // Enter aqui é procurar, e não lançar.
            onKeyDown={(event) => event.key === 'Enter' && event.preventDefault()}
          />
          {achados.length === 0 && <p>{`Nenhum fornecedor encontrado para “${busca.trim()}”.`}</p>}
          {achados.length > 0 && (
            <ul className={styles.produtos}>
              {achados.map((fornecedor) => (
                <li key={fornecedor.id}>
                  <button type="button" className={styles.escolha} onClick={() => escolherAchado(fornecedor)}>
                    {fornecedor.nome}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
      {erro && <ErroDoCampo id={id}>{erro}</ErroDoCampo>}
      {papel === 'admin' ? (
        <>
          {fornecedores.length === 0 && <p>Nenhum fornecedor cadastrado.</p>}
          {cadastrar}
        </>
      ) : (
        <p>{fornecedores.length === 0 ? 'Nenhum fornecedor cadastrado. Peça ao dono para cadastrar.' : 'Não achou? Peça ao dono para cadastrar.'}</p>
      )}
    </fieldset>
  );
}
