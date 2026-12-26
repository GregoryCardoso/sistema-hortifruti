'use client';

import { useQuery, useQueryClient } from '@tanstack/react-query';
import { CircleX, LoaderCircle, WifiOff } from 'lucide-react';
import Link from 'next/link';
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import TelaFormulario from '@/components/TelaFormulario';
import TelaSituacao, { type Situacao } from '@/components/TelaSituacao';
import botao from '@/components/ui/Button.module.css';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import { useEnvio } from '@/lib/envio';
import { pararConsultaDaSessao, trocarDeConta } from '@/lib/sessao';
import { formatarTelefone } from '@/lib/telefone';
import { abrirConvite, ApiRequestError, semResposta, usarConvite } from '@/services/api';
import type { ConviteAberto } from '@/types/api';

const ABRINDO: Situacao = { texto: 'Abrindo o link...', Icone: LoaderCircle, cor: 'neutro', gira: true };
// Igual à mensagem de CONVITE_INVALIDO da API. Sem nada depois do #, não há o que perguntar a ela.
const LINK_INVALIDO = 'Este link não vale mais. Peça um novo para quem enviou.';
const linkAcabou = (error: Error) =>
  error instanceof ApiRequestError && ['CONVITE_USADO', 'CONVITE_INVALIDO'].includes(error.code);

// Outro link aberto na mesma aba só muda o que vem depois do #, sem recarregar a página.
function ouvirEndereco(aoMudar: () => void) {
  window.addEventListener('hashchange', aoMudar);
  return () => window.removeEventListener('hashchange', aoMudar);
}
const lerToken = () => window.location.hash.slice(1);
const semEndereco = () => null;

function LinkAcabou({ mensagem }: { mensagem: string }) {
  return (
    <TelaSituacao situacao={{ texto: mensagem, Icone: CircleX, cor: 'erro' }}>
      <Link href="/entrar" replace className={`${botao.button} ${botao.principal}`}>
        Ir para Entrar
      </Link>
    </TelaSituacao>
  );
}

function CriarSenha({ token, convite }: { token: string; convite: ConviteAberto }) {
  const client = useQueryClient();
  const { enviando, erro, enviar } = useEnvio();
  const [senha, setSenha] = useState('');
  const campoSenha = useRef<HTMLInputElement>(null);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'senha') campoSenha.current?.focus();
  }, [erro]);

  if (erro && linkAcabou(erro)) return <LinkAcabou mensagem={erro.message} />;

  const aoEnviar = () =>
    enviar(async () => {
      await pararConsultaDaSessao(client);
      await usarConvite({ token, senha });
      trocarDeConta(client, '/');
    });

  return (
    <TelaFormulario
      titulo={`Olá, ${convite.nome}`}
      resumo={
        convite.trocaDeSenha
          ? 'Crie uma nova senha. A antiga deixa de valer.'
          : 'Crie uma senha para entrar no sistema.'
      }
      cheia
      erro={erro && erro.field !== 'senha' ? erro.message : undefined}
      botao="Salvar e entrar"
      enviando={enviando}
      onEnviar={aoEnviar}
    >
      {/* Campo de verdade, para o celular salvar a senha junto com o telefone certo. */}
      <Campo
        rotulo="Seu telefone para entrar:"
        type="tel"
        name="telefone"
        autoComplete="username"
        readOnly
        value={formatarTelefone(convite.telefone)}
      />
      <Campo
        ref={campoSenha}
        rotulo="Nova senha"
        type="password"
        name="senha"
        autoComplete="new-password"
        dica="Pelo menos 8 caracteres."
        value={senha}
        onChange={(event) => setSenha(event.target.value)}
        erro={erro?.field === 'senha' ? erro.message : undefined}
      />
    </TelaFormulario>
  );
}

function AbrirConvite({ token }: { token: string }) {
  const { data, error, isFetching, refetch } = useQuery({
    queryKey: ['convite', token],
    queryFn: () => abrirConvite(token),
    // Voltar para o app não pode trocar a tela de quem está digitando.
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
    gcTime: 0,
  });

  if (data) return <CriarSenha token={token} convite={data} />;
  if (!error) return <TelaSituacao situacao={ABRINDO} />;
  if (linkAcabou(error)) return <LinkAcabou mensagem={error.message} />;
  const semRede = semResposta(error);
  return (
    <TelaSituacao situacao={{ texto: error.message, Icone: semRede ? WifiOff : CircleX, cor: semRede ? 'alerta' : 'erro' }}>
      <Button loading={isFetching} onClick={() => refetch({ cancelRefetch: false })}>
        Tentar de novo
      </Button>
    </TelaSituacao>
  );
}

export default function PaginaConvite() {
  const token = useSyncExternalStore(ouvirEndereco, lerToken, semEndereco);

  if (token === null) return <TelaSituacao situacao={ABRINDO} />;
  if (token === '') return <LinkAcabou mensagem={LINK_INVALIDO} />;
  // A chave limpa a senha digitada quando chega outro link.
  return <AbrirConvite key={token} token={token} />;
}
