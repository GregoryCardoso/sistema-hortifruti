import { ChevronLeft, ChevronRight, type LucideIcon } from 'lucide-react';
import AvisoReservado from '@/components/AvisoReservado';
import { mesPorExtenso, somarMeses } from '@/lib/datas';
import styles from './EscolherPeriodo.module.css';

// Guardam o lugar do nome mais comprido, com letra de qualquer tamanho: as setas não se movem.
const COMPRIDOS = ['Fevereiro de 2026', 'Dezembro de 2026'];

// `parada`: continua recebendo o foco, para o teclado não se perder quando o mês chega ao de hoje.
function Seta({ nome, parada = false, onClick, Icone }: { nome: string; parada?: boolean; onClick: () => void; Icone: LucideIcon }) {
  return (
    <button type="button" aria-label={nome} aria-disabled={parada || undefined} className={styles.seta} onClick={() => !parada && onClick()}>
      <Icone aria-hidden="true" />
    </button>
  );
}

// "‹ Dezembro de 2026 ›". `mes` e `mesDeHoje` são AAAA-MM. Não passa do mês de hoje.
export default function EscolherMes({ mes, mesDeHoje, onMudar }: { mes: string; mesDeHoje: string; onMudar: (mes: string) => void }) {
  return (
    <div className={styles.mes}>
      <Seta nome="Mês anterior" Icone={ChevronLeft} onClick={() => onMudar(somarMeses(mes, -1))} />
      <AvisoReservado className={styles.nome} textos={COMPRIDOS} normal="" aviso={mesPorExtenso(mes)} />
      <Seta nome="Mês seguinte" Icone={ChevronRight} parada={mes >= mesDeHoje} onClick={() => onMudar(somarMeses(mes, 1))} />
    </div>
  );
}
