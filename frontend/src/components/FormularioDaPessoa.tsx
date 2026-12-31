'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import Confirmacao from '@/components/Confirmacao';
import LigarDesligar from '@/components/LigarDesligar';
import LinkDeAcesso from '@/components/LinkDeAcesso';
import Campo from '@/components/ui/Campo';
import Formulario from '@/components/ui/Formulario';
import Selecao from '@/components/ui/Selecao';
import VerComoFicou from '@/components/VerComoFicou';
import { MUDA_COM_CLIENTE, MUDA_COM_EQUIPE, MUDA_COM_FORNECEDOR } from '@/lib/cadastros';
import { useEnvio, useGravacao } from '@/lib/envio';
import { NOME_DO_PAPEL } from '@/lib/papeis';
import { reverSessao, useQuemEntrou } from '@/lib/sessao';
import { PESSOAS_DA_EQUIPE, telaDoAcesso, verCliente } from '@/lib/telas';
import { formatarTelefone } from '@/lib/telefone';
import { alterarPessoa, convidarPessoa, gerarNovoLink, ligarPessoa, semResposta } from '@/services/api';
import type { LinkGerado, Papel, Pessoa } from '@/types/api';
import styles from './FormularioDaPessoa.module.css';

const CAMPOS = ['nome', 'telefone', 'papel'];

type Props = {
  // O cadastro da pessoa. Sem ele, ela é da equipe, e só então se escolhe o papel.
  dono?: { papel: 'cliente' | 'fornecedor'; id: string; nome: string; ativo: boolean };
  // Sem `pessoa`, cadastra uma nova e mostra o link dela.
  pessoa?: Pessoa;
  telefoneInicial?: string;
  verComoFicou?: () => Promise<void>;
};

function dicaDoTelefone(pessoa: Pessoa | undefined, propria: boolean) {
  if (!pessoa) return undefined;
  if (propria) return 'Se mudar o telefone, você continua neste aparelho e sai dos outros. A senha é a mesma.';
  return pessoa.temSenha
    ? 'Se mudar o telefone, a pessoa sai de todos os aparelhos e entra com o número novo e a mesma senha.'
    : 'Se mudar o telefone, o link enviado deixa de valer.';
}

type Dono = NonNullable<Props['dono']>;
const DO_DONO = {
  cliente: { tela: verCliente, muda: MUDA_COM_CLIENTE, vinculo: (id: string) => ({ clienteId: id }) },
  fornecedor: { tela: telaDoAcesso, muda: MUDA_COM_FORNECEDOR, vinculo: (id: string) => ({ fornecedorId: id }) },
};
const vinculoDe = ({ papel, id }: Dono) => ({ papel, ...DO_DONO[papel].vinculo(id) });

// Termina na tela do cliente, no acesso do fornecedor ou na lista da equipe. O link gerado ocupa o lugar do formulário e só existe no estado daqui.
export default function FormularioDaPessoa({ dono, pessoa, telefoneInicial = '', verComoFicou }: Props) {
  const client = useQueryClient();
  const { usuario } = useQuemEntrou();
  const propria = pessoa !== undefined && pessoa.id === usuario?.id;
  const destino = dono ? DO_DONO[dono.papel].tela(dono.id) : PESSOAS_DA_EQUIPE;
  const gravacao = { lista: destino, muda: dono ? DO_DONO[dono.papel].muda : MUDA_COM_EQUIPE };
  const salvar = useGravacao(gravacao);
  const novoLink = useGravacao(gravacao);
  const ligar = useGravacao(gravacao);
  const recarga = useEnvio();
  const [link, setLink] = useState<LinkGerado | null>(null);
  const [nome, setNome] = useState(pessoa?.nome ?? '');
  const [telefone, setTelefone] = useState(formatarTelefone(pessoa?.telefone ?? telefoneInicial));
  const [papel, setPapel] = useState<Papel | ''>(pessoa?.papel ?? '');
  const campoNome = useRef<HTMLInputElement>(null);
  const campoTelefone = useRef<HTMLInputElement>(null);
  const campoPapel = useRef<HTMLSelectElement>(null);
  const { enviando, erro } = salvar;

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'nome') campoNome.current?.focus();
    if (erro?.field === 'telefone') campoTelefone.current?.focus();
    if (erro?.field === 'papel') campoPapel.current?.focus();
  }, [erro]);

  if (link) return <LinkDeAcesso link={link} destino={destino} />;

  const escolhePapel = !dono && !propria;

  function aoEnviar() {
    recarga.limparErro();
    const sujeito = `A pessoa ${nome.trim()}`.trim();
    if (!pessoa) {
      void salvar.gravar({
        acao: () => convidarPessoa({ nome, telefone, ...(dono ? vinculoDe(dono) : { papel }) }),
        sujeito,
        feito: 'cadastrada',
        mostrar: setLink,
        perdido: (gerado) => `${gerado.nome} foi cadastrada, mas o link não apareceu porque você saiu da tela. Abra o cadastro e gere outro.`,
      });
      return;
    }
    void salvar.gravar({
      acao: async () => {
        const salva = await alterarPessoa(pessoa.id, { nome, telefone, ...(escolhePapel && { papel }), versao: pessoa.versao });
        if (propria) reverSessao(client);
        return salva;
      },
      aviso: 'Pessoa salva.',
      sujeito,
      feito: 'salva',
    });
  }

  const aoGerarLink = ({ id, nome: dela }: Pessoa) =>
    novoLink.gravar({
      acao: () => gerarNovoLink(id),
      sujeito: `O link de ${dela}`,
      feito: 'gerado',
      mostrar: setLink,
      perdido: (gerado) => `O link de ${gerado.nome} foi gerado, mas não apareceu porque você saiu da tela. Gere outro.`,
    });

  const erroDe = (campo: string) => (erro?.field === campo ? erro.message : undefined);
  const semCampo = erro && !CAMPOS.includes(erro.field ?? '') ? erro : null;
  // A API pode ter cadastrado sem a resposta chegar. Repetir não duplica: o telefone já estará em uso.
  const talvezCadastrada = semCampo && !pessoa && semResposta(semCampo);
  const ocupado = enviando || recarga.enviando;
  return (
    <>
      <Formulario
        erro={talvezCadastrada ? 'Sem resposta do sistema. A pessoa pode ter sido cadastrada. Confira na lista.' : semCampo?.message}
        saida={semCampo?.code === 'PESSOA_MUDOU' && verComoFicou && <VerComoFicou recarga={recarga} buscar={verComoFicou} />}
        botao={pessoa ? 'Salvar' : 'Salvar e gerar link'}
        enviando={enviando}
        esperando={recarga.enviando}
        travado={novoLink.enviando || ligar.enviando}
        onEnviar={aoEnviar}
      >
        {dono && <p className={styles.dono}>{`Pessoa de ${dono.nome}`}</p>}
        <Campo
          ref={campoNome}
          rotulo="Nome"
          name="nome"
          autoComplete="off"
          maxLength={60}
          value={nome}
          onChange={(event) => setNome(event.target.value)}
          erro={erroDe('nome')}
        />
        <Campo
          ref={campoTelefone}
          rotulo="Telefone com DDD"
          type="tel"
          name="telefone"
          autoComplete="off"
          value={telefone}
          onChange={(event) => setTelefone(event.target.value)}
          erro={erroDe('telefone')}
          dica={dicaDoTelefone(pessoa, propria)}
        />
        {escolhePapel && (
          <Selecao
            ref={campoPapel}
            rotulo="Papel"
            name="papel"
            value={papel}
            onChange={(event) => setPapel(event.target.value as Papel | '')}
            erro={erroDe('papel')}
            dica={papel === 'admin' ? 'Vê e muda tudo, inclusive o financeiro.' : undefined}
          >
            {papel === '' && <option value="">Escolha o papel</option>}
            <option value="funcionario">{NOME_DO_PAPEL.funcionario}</option>
            <option value="admin">{NOME_DO_PAPEL.admin}</option>
          </Selecao>
        )}
      </Formulario>
      {propria && (
        <p className={styles.link}>Para trocar o seu papel, a sua senha ou desativar o seu acesso, peça a outro administrador.</p>
      )}
      {pessoa && !propria && (
        <>
          <div className={styles.link} inert={ocupado || ligar.enviando}>
            {pessoa.ativo && (dono?.ativo ?? true) ? (
              <Confirmacao
                gatilho="Gerar novo link"
                pergunta={`Gerar novo link para ${pessoa.nome}?`}
                explicacao={
                  pessoa.temSenha
                    ? 'A pessoa sai de todos os aparelhos agora. A senha atual vale até ela criar outra.'
                    : 'O link anterior deixa de valer.'
                }
                acao="Gerar link"
                enviando={novoLink.enviando}
                erro={novoLink.erro?.message}
                onAbrir={novoLink.limparErro}
                onConfirmar={() => aoGerarLink(pessoa)}
              />
            ) : (
              <p>{dono && !dono.ativo ? `O ${dono.papel} está desativado. Reative o cadastro dele para gerar um link.` : 'Reative para gerar um link.'}</p>
            )}
          </div>
          <LigarDesligar
            ativo={pessoa.ativo}
            coisa="pessoa"
            genero="a"
            nome={pessoa.nome}
            explicacao="A pessoa deixa de entrar no sistema agora. O que ela já fez continua registrado. Você pode reativar quando quiser."
            envio={ligar}
            travado={ocupado || novoLink.enviando}
            mudar={(ativo) => ligarPessoa(pessoa.id, ativo)}
          />
        </>
      )}
    </>
  );
}
