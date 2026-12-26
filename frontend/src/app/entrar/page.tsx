'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import TelaFormulario from '@/components/TelaFormulario';
import Campo from '@/components/ui/Campo';
import { useEnvio } from '@/lib/envio';
import { entrarComo, useSessao } from '@/lib/sessao';
import { destinoSeguro } from '@/lib/telas';
import { entrar } from '@/services/api';

const CAMPO_VAZIO = 'Preencha este campo.';

// A tela pedida antes de entrar, se for daqui. Lida na hora de usar.
const destino = () => destinoSeguro(new URLSearchParams(window.location.search).get('voltar'));

export default function PaginaEntrar() {
  const router = useRouter();
  const client = useQueryClient();
  const { data: usuario } = useSessao();
  const { enviando, erro, enviar, limparErro } = useEnvio();
  const [telefone, setTelefone] = useState('');
  const [senha, setSenha] = useState('');
  const [conferirVazios, setConferirVazios] = useState(false);
  const campoTelefone = useRef<HTMLInputElement>(null);
  const campoSenha = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (usuario) router.replace(destino());
  }, [usuario, router]);

  // O foco faz o leitor de tela anunciar o erro ligado ao campo.
  useEffect(() => {
    if (erro?.field === 'telefone') campoTelefone.current?.focus();
    if (erro?.field === 'senha') campoSenha.current?.focus();
  }, [erro]);

  function aoEnviar() {
    setConferirVazios(true);
    if (!telefone || !senha) {
      limparErro();
      (telefone ? campoSenha : campoTelefone).current?.focus();
      return;
    }
    // O telefone vai como foi digitado. Quem normaliza é a API.
    enviar(() => entrarComo(client, () => entrar({ telefone, senha }), destino));
  }

  const erroDe = (campo: string, valor: string) => {
    if (conferirVazios && !valor) return CAMPO_VAZIO;
    return erro?.field === campo ? erro.message : undefined;
  };

  return (
    <TelaFormulario
      titulo="Entrar"
      erro={erro && !erro.field ? erro.message : undefined}
      botao="Entrar"
      enviando={enviando}
      onEnviar={aoEnviar}
      rodape={<p>Esqueceu a senha? Peça um novo link para quem cuida dos seus pedidos.</p>}
    >
      <Campo
        ref={campoTelefone}
        rotulo="Telefone com DDD"
        type="tel"
        name="telefone"
        autoComplete="username"
        value={telefone}
        onChange={(event) => setTelefone(event.target.value)}
        erro={erroDe('telefone', telefone)}
      />
      <Campo
        ref={campoSenha}
        rotulo="Senha"
        type="password"
        name="senha"
        autoComplete="current-password"
        value={senha}
        onChange={(event) => setSenha(event.target.value)}
        erro={erroDe('senha', senha)}
      />
    </TelaFormulario>
  );
}
