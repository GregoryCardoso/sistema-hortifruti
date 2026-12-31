import type { Metadata } from 'next';
import Link from 'next/link';
import botao from '@/components/ui/Button.module.css';
import { LANCAMENTOS } from '@/lib/telas';

export const metadata: Metadata = { title: 'Financeiro' };

export default function PaginaFinanceiro() {
  return (
    <Link href={LANCAMENTOS} prefetch={false} className={`${botao.button} ${botao.secundaria}`}>
      Lançamentos
    </Link>
  );
}
