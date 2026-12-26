'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import LigarDesligar from '@/components/LigarDesligar';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Formulario from '@/components/ui/Formulario';
import Marcar from '@/components/ui/Marcar';
import Selecao from '@/components/ui/Selecao';
import { MUDA_COM_PRODUTO } from '@/lib/catalogo';
import { esquecerListas, FalhaParcial, useEnvio, useGravacao } from '@/lib/envio';
import { FOTO_NAO_ABRE, reduzirFoto } from '@/lib/foto';
import { PRODUTOS } from '@/lib/telas';
import { alterarProduto, ApiRequestError, criarProduto, enviarFoto, ligarProduto, tirarFoto } from '@/services/api';
import type { Produto, Unidade } from '@/types/api';
import EscolherFoto from './EscolherFoto';
import styles from './FormularioDoProduto.module.css';

// No catálogo a foto aparece pequena.
const LADO_DA_FOTO = 800;
const GRAVACAO = { lista: PRODUTOS, muda: MUDA_COM_PRODUTO };
// Os valores da seleção. As categorias levam um começo próprio, para nenhuma se confundir com "Nova categoria".
const NOVA = 'nova';
const existente = (categoria: string) => `existe:${categoria}`;

type FotoEscolhida = { foto: Blob; url: string } | 'tirar' | null;
type Props = {
  produto: Produto | null;
  unidades: Unidade[];
  categorias: string[];
  onVerComoFicou: (id: string) => Promise<void>;
};

// Caixas de marcar com o conteúdo de cada unidade. A ordem de `marcadas` é a do toque.
function useUnidadesMarcadas(produto: Produto | null) {
  const iniciais = produto?.unidades ?? [];
  const [marcadas, setMarcadas] = useState(iniciais.map((u) => u.unidadeId));
  const [principal, setPrincipal] = useState(iniciais.find((u) => u.principal)?.unidadeId);
  // Desmarcar não apaga: marcar de novo traz o que estava escrito.
  const [conteudos, setConteudos] = useState(Object.fromEntries(iniciais.map((u) => [u.unidadeId, u.conteudo ?? ''])));

  function marcar(id: string, marcada: boolean) {
    const novas = marcada ? [...marcadas, id] : marcadas.filter((outra) => outra !== id);
    setMarcadas(novas);
    if (!principal || !novas.includes(principal)) setPrincipal(novas[0]);
  }
  return {
    marcadas,
    principal,
    marcar,
    setPrincipal,
    conteudoDe: (id: string) => conteudos[id] ?? '',
    escrever: (id: string, conteudo: string) => setConteudos((atuais) => ({ ...atuais, [id]: conteudo })),
    paraEnviar: () => marcadas.map((id) => ({ unidadeId: id, conteudo: conteudos[id] ?? '', principal: id === principal })),
  };
}

// Sem `produto`, cria um novo. Nada é enviado antes de "Salvar", nem a foto.
export default function FormularioDoProduto({ produto, unidades, categorias, onVerComoFicou }: Props) {
  const client = useQueryClient();
  const { enviando, erro, gravar, limparErro } = useGravacao(GRAVACAO);
  const ligar = useGravacao(GRAVACAO);
  // "Ver como ficou". Dando certo, o formulário recomeça.
  const recarga = useEnvio();
  const id = useId();

  // Muda quando os dados foram salvos e a foto falhou: o próximo "Salvar" altera em vez de criar outro.
  const [salvo, setSalvo] = useState(produto && { id: produto.id, versao: produto.versao });
  const [nome, setNome] = useState(produto?.nome ?? '');
  const [categoria, setCategoria] = useState(produto?.categoria ? existente(produto.categoria) : '');
  const [novaCategoria, setNovaCategoria] = useState('');
  const [faltaCategoria, setFaltaCategoria] = useState(false);
  const [emFalta, setEmFalta] = useState(produto ? !produto.disponivel : false);
  const escolha = useUnidadesMarcadas(produto);

  const [fotoEscolhida, setFotoEscolhida] = useState<FotoEscolhida>(null);
  const [abrindoFoto, setAbrindoFoto] = useState(false);
  const [erroDaFoto, setErroDaFoto] = useState<string>();
  // A foto que "falhou" pode ter chegado, e só a resposta se perdeu.
  const tentouEnviarFoto = useRef(false);

  const campoNome = useRef<HTMLInputElement>(null);
  const campoCategoria = useRef<HTMLSelectElement>(null);
  const campoNovaCategoria = useRef<HTMLInputElement>(null);
  const grupoDeUnidades = useRef<HTMLFieldSetElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'nome') campoNome.current?.focus();
    if (erro?.field === 'categoria') (campoNovaCategoria.current ?? campoCategoria.current)?.focus();
    if (erro?.field === 'unidades') grupoDeUnidades.current?.focus();
  }, [erro]);

  const urlEscolhida = fotoEscolhida && fotoEscolhida !== 'tirar' ? fotoEscolhida.url : null;
  useEffect(() => {
    if (urlEscolhida) return () => URL.revokeObjectURL(urlEscolhida);
  }, [urlEscolhida]);

  const doProduto = (produto?.unidades ?? []).filter((u) => !u.ativa).map((u) => ({ id: u.unidadeId, nome: `${u.nome} (desativada)` }));
  const opcoes = [...unidades.filter((unidade) => unidade.ativo), ...doProduto];
  if (!unidades.some((unidade) => unidade.ativo)) {
    return <p className={styles.aviso}>Cadastre uma unidade antes, em Mais, Unidades.</p>;
  }

  async function escolherFoto(arquivo: File) {
    setAbrindoFoto(true);
    setErroDaFoto(undefined);
    try {
      const foto = await reduzirFoto(arquivo, LADO_DA_FOTO);
      setFotoEscolhida({ foto, url: URL.createObjectURL(foto) });
    } catch {
      setErroDaFoto(FOTO_NAO_ABRE);
    } finally {
      setAbrindoFoto(false);
    }
  }

  async function salvarFoto(produtoId: string) {
    if (!fotoEscolhida) return;
    const tirando = fotoEscolhida === 'tirar';
    if (!tirando) tentouEnviarFoto.current = true;
    try {
      await (tirando ? tirarFoto(produtoId) : enviarFoto(produtoId, fotoEscolhida.foto));
    } catch (err) {
      const { code, status } = err instanceof ApiRequestError ? err : { code: 'ERRO', status: undefined };
      const falta = `foi salvo, mas a foto não foi ${tirando ? 'retirada' : 'enviada'}.`;
      throw new FalhaParcial(
        { code, status, message: `O produto ${falta} Toque em Salvar para tentar de novo.` },
        `O produto ${nome.trim()} ${falta}`
      );
    }
  }

  function aoEnviar() {
    if (abrindoFoto) return;
    recarga.limparErro();
    const semCategoria = categoria === NOVA && !novaCategoria.trim();
    setFaltaCategoria(semCategoria);
    if (semCategoria) {
      limparErro();
      campoNovaCategoria.current?.focus();
      return;
    }
    const acao = async () => {
      const dados = {
        nome,
        categoria: categoria === NOVA ? novaCategoria : (categorias.find((c) => existente(c) === categoria) ?? ''),
        disponivel: !emFalta,
        unidades: escolha.paraEnviar(),
      };
      const { id: produtoId, versao } = await (salvo ? alterarProduto(salvo.id, { ...dados, versao: salvo.versao }) : criarProduto(dados));
      setSalvo({ id: produtoId, versao });
      // Quem voltar à lista enquanto a foto sobe já vê o produto.
      esquecerListas(client, MUDA_COM_PRODUTO);
      await salvarFoto(produtoId);
    };
    void gravar({ acao, aviso: 'Produto salvo.', sujeito: `O produto ${nome.trim()}`.trim(), feito: 'salvo' });
  }

  const erroDe = (campo: string) => (erro?.field === campo ? erro.message : undefined);
  const erroGeral = erro && !['nome', 'categoria', 'unidades'].includes(erro.field ?? '') ? erro.message : undefined;
  const erroDasUnidades = erroDe('unidades');
  const fotoAtual = fotoEscolhida === 'tirar' ? null : (urlEscolhida ?? produto?.fotoUrl ?? null);

  return (
    <>
      <Formulario
        erro={erroGeral}
        saida={
          erro?.code === 'PRODUTO_MUDOU' &&
          salvo && (
            <>
              {recarga.erro && (
                <p role="alert" className={styles.falha}>
                  {`Não foi possível ver como ficou. ${recarga.erro.message}`}
                </p>
              )}
              <Button variant="secundaria" loading={recarga.enviando} onClick={() => recarga.enviar(() => onVerComoFicou(salvo.id))}>
                Ver como ficou
              </Button>
            </>
          )
        }
        botao="Salvar"
        enviando={enviando}
        esperando={abrindoFoto || recarga.enviando}
        travado={ligar.enviando}
        onEnviar={aoEnviar}
      >
        <EscolherFoto
          url={fotoAtual}
          abrindo={abrindoFoto}
          erro={erroDaFoto}
          onEscolher={escolherFoto}
          onTirar={() => {
            setErroDaFoto(undefined);
            setFotoEscolhida(produto?.fotoUrl || tentouEnviarFoto.current ? 'tirar' : null);
          }}
        />
        <Campo
          ref={campoNome}
          rotulo="Nome do produto"
          name="nome"
          maxLength={80}
          autoComplete="off"
          value={nome}
          onChange={(event) => setNome(event.target.value)}
          erro={erroDe('nome')}
          dica={produto ? 'Pedidos e notas que já existem continuam com o nome antigo.' : undefined}
        />
        <Selecao
          ref={campoCategoria}
          rotulo="Categoria (opcional)"
          name="categoria"
          value={categoria}
          onChange={(event) => setCategoria(event.target.value)}
          erro={categoria === NOVA ? undefined : erroDe('categoria')}
        >
          <option value="">Sem categoria</option>
          {categorias.map((c) => (
            <option key={c} value={existente(c)}>
              {c}
            </option>
          ))}
          <option value={NOVA}>Nova categoria</option>
        </Selecao>
        {categoria === NOVA && (
          <Campo
            ref={campoNovaCategoria}
            rotulo="Nome da nova categoria"
            name="nova-categoria"
            maxLength={40}
            autoComplete="off"
            value={novaCategoria}
            onChange={(event) => setNovaCategoria(event.target.value)}
            erro={faltaCategoria && !novaCategoria.trim() ? 'Preencha este campo.' : erroDe('categoria')}
          />
        )}
        <fieldset ref={grupoDeUnidades} tabIndex={-1} className={styles.grupo} aria-describedby={erroDasUnidades ? `${id}-unidades` : undefined}>
          <legend className={styles.rotulo}>Unidades</legend>
          {opcoes.map((unidade) => {
            const marcada = escolha.marcadas.includes(unidade.id);
            return (
              <div key={unidade.id}>
                <Marcar rotulo={unidade.nome} checked={marcada} onChange={(event) => escolha.marcar(unidade.id, event.target.checked)} />
                {marcada && (
                  <div className={styles.conteudo}>
                    <Campo
                      rotulo={`Conteúdo: ${unidade.nome} (opcional)`}
                      dica="Exemplo: 20 kg"
                      autoComplete="off"
                      maxLength={30}
                      value={escolha.conteudoDe(unidade.id)}
                      onChange={(event) => escolha.escrever(unidade.id, event.target.value)}
                    />
                  </div>
                )}
              </div>
            );
          })}
          {erroDasUnidades && <ErroDoCampo id={`${id}-unidades`}>{erroDasUnidades}</ErroDoCampo>}
        </fieldset>
        {escolha.marcadas.length > 1 && (
          <Selecao
            rotulo="Unidade principal"
            dica="É a que aparece primeiro no catálogo."
            value={escolha.principal}
            onChange={(event) => escolha.setPrincipal(event.target.value)}
          >
            {opcoes
              .filter((unidade) => escolha.marcadas.includes(unidade.id))
              .map((unidade) => (
                <option key={unidade.id} value={unidade.id}>
                  {unidade.nome}
                </option>
              ))}
          </Selecao>
        )}
        <Marcar
          rotulo="Em falta"
          dica="Aparece no catálogo, mas não pode ser pedido."
          checked={emFalta}
          onChange={(event) => setEmFalta(event.target.checked)}
        />
      </Formulario>
      {produto && (
        <LigarDesligar
          ativo={produto.ativo}
          coisa="produto"
          genero="o"
          nome={produto.nome}
          explicacao="Ele sai do catálogo. Pedidos e notas que já têm este produto não mudam. Você pode reativar quando quiser."
          envio={ligar}
          travado={enviando || recarga.enviando}
          mudar={(ativo) => ligarProduto(produto.id, ativo)}
        />
      )}
    </>
  );
}
