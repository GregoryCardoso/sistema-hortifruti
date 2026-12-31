import AtivosEDesativados from '@/components/AtivosEDesativados';
import Cartao, { Cartoes } from '@/components/Cartao';
import { diaEHora } from '@/lib/datas';
import { ehDaEquipe, NOME_DO_PAPEL } from '@/lib/papeis';
import { formatarTelefone } from '@/lib/telefone';
import type { Pessoa } from '@/types/api';

function etiquetas({ ativo, temSenha, linkAte }: Pessoa): string[] {
  if (!ativo) return [];
  if (linkAte) return [`${temSenha ? 'Link de nova senha até' : 'Link vale até'} ${diaEHora(linkAte)}`];
  return temSenha ? [] : ['Sem acesso. Gere um novo link'];
}

type Props = { pessoas: Pessoa[]; abrir: (pessoa: Pessoa) => string; Titulo?: 'h2' | 'h3' };

// Os cartões das pessoas de um cliente, de um fornecedor ou da equipe. O papel só aparece na equipe.
export default function ListaDePessoas({ pessoas, abrir, Titulo }: Props) {
  return (
    <AtivosEDesativados itens={pessoas} titulo="Desativadas" Titulo={Titulo}>
      {(grupo) => (
        <Cartoes>
          {grupo.map((pessoa) => (
            <Cartao
              key={pessoa.id}
              href={abrir(pessoa)}
              titulo={pessoa.nome}
              detalhes={[formatarTelefone(pessoa.telefone), ehDaEquipe(pessoa.papel) ? NOME_DO_PAPEL[pessoa.papel] : null]}
              etiquetas={etiquetas(pessoa)}
              desativado={!pessoa.ativo}
            />
          ))}
        </Cartoes>
      )}
    </AtivosEDesativados>
  );
}
