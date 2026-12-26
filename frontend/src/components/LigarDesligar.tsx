'use client';

import Confirmacao from '@/components/Confirmacao';
import Button from '@/components/ui/Button';
import type { Gravacao } from '@/lib/envio';
import styles from './LigarDesligar.module.css';

type Props = {
  ativo: boolean;
  // 'produto' ou 'unidade'.
  coisa: string;
  nome: string;
  // Terminação de "desativado" e "desativada".
  genero: 'o' | 'a';
  explicacao: string;
  // Fica com quem chama, para travar o formulário enquanto grava.
  envio: Gravacao;
  // O formulário está enviando: nada aqui responde.
  travado: boolean;
  mudar: (ativo: boolean) => Promise<unknown>;
};

// Desativar pede confirmação; reativar, não.
export default function LigarDesligar({ ativo, coisa, nome, genero, explicacao, envio, travado, mudar }: Props) {
  const { enviando, erro, gravar, limparErro } = envio;
  const ligar = (novo: boolean) => {
    const feito = `${novo ? 'reativad' : 'desativad'}${genero}`;
    const Coisa = coisa[0].toUpperCase() + coisa.slice(1);
    return gravar({ acao: () => mudar(novo), aviso: `${Coisa} ${feito}.`, sujeito: `${genero.toUpperCase()} ${coisa} ${nome}`, feito });
  };
  return (
    <div className={styles.area} inert={travado}>
      {ativo ? (
        <Confirmacao
          gatilho={`Desativar ${coisa}`}
          pergunta={`Desativar ${nome}?`}
          explicacao={explicacao}
          acao="Desativar"
          enviando={enviando}
          erro={erro?.message}
          onAbrir={limparErro}
          onConfirmar={() => ligar(false)}
        />
      ) : (
        <>
          {erro && (
            <p role="alert" className={styles.erro}>
              {erro.message}
            </p>
          )}
          <Button variant="secundaria" loading={enviando} onClick={() => ligar(true)}>
            {`Reativar ${coisa}`}
          </Button>
        </>
      )}
    </div>
  );
}
