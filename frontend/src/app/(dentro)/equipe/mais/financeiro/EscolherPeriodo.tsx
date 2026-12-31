import { useRef, useState, type FormEvent } from 'react';
import AvisoReservado from '@/components/AvisoReservado';
import Button from '@/components/ui/Button';
import Campo from '@/components/ui/Campo';
import { ErroDoCampo } from '@/components/ui/CampoBase';
import Selecao from '@/components/ui/Selecao';
import { hojeEmSaoPaulo } from '@/lib/datas';
import { diasComAno, type Dias, type Periodo } from '@/lib/financeiro';
import { ApiRequestError } from '@/services/api';
import fornecedor from '../fornecedores/Fornecedor.module.css';
import EscolherMes from './EscolherMes';
import styles from './EscolherPeriodo.module.css';

const TIPOS: Record<Periodo['tipo'], string> = { hoje: 'Hoje', semana: 'Semana', mes: 'Mês', datas: 'Escolher datas' };
// Guarda o lugar dos dias, que só chegam com a resposta.
const DIAS_COMPRIDOS = [diasComAno({ inicio: '2026-12-28', fim: '2027-01-03' })];
const FALTA_A_DATA = 'Escolha a data.';

// A API não aceitou o período: quem diz é o EscolherPeriodo, no campo, e não há números para mostrar.
export const recusaDoPeriodo = (error: Error | null): ApiRequestError | null => (error instanceof ApiRequestError && error.status === 400 ? error : null);

type PropsDasDatas = { periodo: Dias; hoje: string; recusa: ApiRequestError | null; onVer: (dias: Dias) => void };
// Só o toque em "Ver" troca o período. Até lá, os números e os dias embaixo são os de antes.
function Datas({ periodo, hoje, recusa, onVer }: PropsDasDatas) {
  const [{ inicio, fim }, setDias] = useState<Dias>({ inicio: periodo.inicio, fim: periodo.fim });
  const [conferiu, setConferiu] = useState(false);
  const campoInicio = useRef<HTMLInputElement>(null);
  const campoFim = useRef<HTMLInputElement>(null);
  const falta = { inicio: inicio ? undefined : FALTA_A_DATA, fim: !fim ? FALTA_A_DATA : fim < inicio ? 'O fim não pode ser antes do início.' : undefined };
  // A recusa é das datas enviadas: some quando elas mudam.
  const enviadas = inicio === periodo.inicio && fim === periodo.fim;
  const erroDe = (campo: keyof Dias) => (conferiu ? falta[campo] : undefined) ?? (enviadas && recusa?.field === campo ? recusa.message : undefined);
  function ver(event: FormEvent) {
    event.preventDefault();
    setConferiu(true);
    if (falta.inicio) campoInicio.current?.focus();
    else if (falta.fim) campoFim.current?.focus();
    else onVer({ inicio, fim });
  }
  return (
    <form noValidate onSubmit={ver} className={fornecedor.secao}>
      <Campo ref={campoInicio} rotulo="Do dia" name="inicio" type="date" max={hoje} value={inicio} onChange={(event) => setDias({ inicio: event.target.value, fim })} erro={erroDe('inicio')} />
      <Campo ref={campoFim} rotulo="Até o dia" name="fim" type="date" min={inicio} value={fim} onChange={(event) => setDias({ inicio, fim: event.target.value })} erro={erroDe('fim')} />
      <Button type="submit" variant="secundaria">
        Ver
      </Button>
    </form>
  );
}

type Props = {
  // Os dois de `usePeriodoNoEndereco`.
  periodo: Periodo;
  onMudar: (novo: Periodo) => void;
  // O do servidor, da resposta mais nova de qualquer período. Sem nenhuma, o do aparelho serve só para as setas.
  hoje: string | undefined;
  // Os da resposta deste mesmo período. Sem ela, ainda não há números para dar nome.
  dias: Dias | undefined;
  recusa: ApiRequestError | null;
};

// Serve às telas do Financeiro que mostram um período. Fica fora da `Consulta`: nada aqui se move enquanto os números não chegam.
export default function EscolherPeriodo({ periodo, onMudar, hoje = hojeEmSaoPaulo(), dias, recusa }: Props) {
  const mesDeHoje = hoje.slice(0, 7);

  function mudarTipo(tipo: Periodo['tipo']) {
    if (tipo === 'mes') return onMudar({ tipo, mes: mesDeHoje });
    // Começa pelos dias que já estão na tela.
    if (tipo === 'datas') return onMudar({ tipo, inicio: dias?.inicio ?? hoje, fim: dias?.fim ?? hoje });
    onMudar({ tipo });
  }

  const noCampo = periodo.tipo === 'datas' && (recusa?.field === 'inicio' || recusa?.field === 'fim');
  return (
    <div className={fornecedor.secao}>
      <Selecao rotulo="Período" name="periodo" value={periodo.tipo} onChange={(event) => mudarTipo(event.target.value as Periodo['tipo'])}>
        {(Object.keys(TIPOS) as Periodo['tipo'][]).map((tipo) => (
          <option key={tipo} value={tipo}>
            {TIPOS[tipo]}
          </option>
        ))}
      </Selecao>
      {/* Sem mês no endereço, o nome é o do mês que veio: o dia pode ter virado. */}
      {periodo.tipo === 'mes' && <EscolherMes mes={periodo.mes || (dias?.inicio ?? hoje).slice(0, 7)} mesDeHoje={mesDeHoje} onMudar={(mes) => onMudar({ tipo: 'mes', mes })} />}
      {periodo.tipo === 'datas' && <Datas periodo={periodo} hoje={hoje} recusa={recusa} onVer={(novos) => onMudar({ tipo: 'datas', ...novos })} />}
      {periodo.tipo !== 'mes' && <AvisoReservado className={styles.dias} textos={DIAS_COMPRIDOS} normal="" aviso={dias ? diasComAno(dias) : null} />}
      {recusa && !noCampo && (
        <div role="alert">
          <ErroDoCampo>{recusa.message}</ErroDoCampo>
        </div>
      )}
    </div>
  );
}
