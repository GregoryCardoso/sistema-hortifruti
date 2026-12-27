'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import Button from '@/components/ui/Button';
import botao from '@/components/ui/Button.module.css';
import Campo from '@/components/ui/Campo';
import { data, dataEHora } from '@/lib/datas';
import { formatarTelefone } from '@/lib/telefone';
import type { LinkGerado } from '@/types/api';
import styles from './LinkDeAcesso.module.css';

type Props = { link: LinkGerado; destino: string };

// O link que dá acesso à conta de alguém. Existe só aqui, nas propriedades: saiu da tela, some.
// Nunca vai em endereço, nem no do WhatsApp: ficaria no histórico e no servidor deles antes de a pessoa enviar.
export default function LinkDeAcesso({ link: { nome, telefone, expiraEm, caminho }, destino }: Props) {
  const endereco = window.location.origin + caminho;
  const idDaDica = useId();
  const titulo = useRef<HTMLHeadingElement>(null);
  const campo = useRef<HTMLInputElement>(null);
  const compartilhando = useRef(false);
  const [copiado, setCopiado] = useState(false);
  const [falha, setFalha] = useState<string | null>(null);

  useEffect(() => titulo.current?.focus(), []);

  function limpar() {
    setCopiado(false);
    setFalha(null);
  }

  async function compartilhar() {
    // O navegador recusa um segundo pedido com o primeiro ainda aberto.
    if (compartilhando.current) return;
    compartilhando.current = true;
    limpar();
    try {
      await navigator.share({
        text: `Olá, ${nome}! Este é o seu link para entrar no sistema de pedidos: ${endereco} Vale até ${data(expiraEm)} e só funciona uma vez.`,
      });
    } catch (err) {
      // Desistir não é erro.
      if ((err as Error).name !== 'AbortError') setFalha('Não foi possível compartilhar. Copie o link.');
    } finally {
      compartilhando.current = false;
    }
  }

  async function copiar() {
    limpar();
    try {
      await navigator.clipboard.writeText(endereco);
      setCopiado(true);
    } catch {
      // Sem permissão, ou `http` fora do próprio computador, onde o navegador nem oferece copiar.
      campo.current?.focus();
      campo.current?.select();
      setFalha('Não foi possível copiar. Segure o dedo no link para copiar.');
    }
  }

  return (
    <div className={styles.tela}>
      <div className={styles.dados}>
        <h2 ref={titulo} tabIndex={-1} className={styles.titulo}>
          {`Link de acesso de ${nome}`}
        </h2>
        <p>{`Envie para ${formatarTelefone(telefone)}. Vale até ${dataEHora(expiraEm)}, e só funciona uma vez.`}</p>
        <p className={styles.aviso}>Este link aparece só agora. Se perder, gere outro.</p>
      </div>
      <Campo ref={campo} rotulo="Link" readOnly autoComplete="off" value={endereco} />
      <div className={styles.acoes}>
        {'share' in navigator && <Button onClick={compartilhar}>Compartilhar</Button>}
        <Button variant={'share' in navigator ? 'secundaria' : 'principal'} onClick={copiar}>
          Copiar link
        </Button>
        {/* Sempre na página: o leitor de tela só anuncia o texto que entra em uma região que já existia. */}
        <div role="status">{copiado && <p className={styles.copiado}>Link copiado.</p>}</div>
        {falha && (
          <p role="alert" className={styles.falha}>
            {falha}
          </p>
        )}
        {!('share' in navigator) && (
          <>
            <a
              href={`https://wa.me/55${telefone}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-describedby={idDaDica}
              className={`${botao.button} ${botao.secundaria}`}
            >
              Abrir conversa no WhatsApp
            </a>
            <p id={idDaDica}>Copie o link antes e cole na conversa.</p>
          </>
        )}
      </div>
      <div className={styles.pronto}>
        <Link href={destino} replace prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
          Pronto
        </Link>
      </div>
    </div>
  );
}
