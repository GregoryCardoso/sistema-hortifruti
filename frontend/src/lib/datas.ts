// Datas para mostrar, sempre no horário do Brasil, seja qual for o do aparelho.
const FORMATO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// Montado por partes: a pontuação entre data e hora muda de um navegador para outro.
function partes(iso: string) {
  const { day, month, year, hour, minute } = Object.fromEntries(FORMATO.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
  return { diaEMes: `${day}/${month}`, ano: year, hora: `${hour}:${minute}` };
}

// O dia de hoje pelo relógio do aparelho, como AAAA-MM-DD: é o formato sueco. Só para aviso e para quando o servidor não responde.
const DIA = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
export const hojeEmSaoPaulo = (agora = Date.now()): string => DIA.format(agora);

// O dia, no Brasil, de um instante.
export const diaDoInstante = (iso: string): string => DIA.format(new Date(iso));

// O dia da entrega vem sem hora (AAAA-MM-DD) e não tem fuso.
const DO_DIA = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', weekday: 'long' });
const DO_INSTANTE = new Intl.DateTimeFormat('pt-BR', { timeZone: 'America/Sao_Paulo', weekday: 'long' });
const semFeira = (nome: string) => nome.replace('-feira', '');

// O dia antes ou depois de um dia sem hora.
export const somarDias = (dia: string, dias: number): string => new Date(Date.parse(`${dia}T00:00:00Z`) + dias * 86_400_000).toISOString().slice(0, 10);

// "2026-12-28" vira "28/12".
export const diaEMes = (dia: string): string => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

// "2026-12-28" vira "28/12/2026".
export const diaMesEAno = (dia: string): string => `${diaEMes(dia)}/${dia.slice(0, 4)}`;

// "2026-12" vira "Dezembro de 2026".
const DO_MES = new Intl.DateTimeFormat('pt-BR', { timeZone: 'UTC', month: 'long' });
export function mesPorExtenso(mes: string): string {
  const nome = DO_MES.format(new Date(`${mes}-01T00:00:00Z`));
  return `${nome[0].toUpperCase()}${nome.slice(1)} de ${mes.slice(0, 4)}`;
}

// O mês antes ou depois, como AAAA-MM.
export function somarMeses(mes: string, meses: number): string {
  const dia = new Date(`${mes}-01T00:00:00Z`);
  dia.setUTCMonth(dia.getUTCMonth() + meses);
  return dia.toISOString().slice(0, 7);
}

// "2026-12-28" vira "segunda, 28/12".
export const diaDaSemana = (dia: string): string => `${semFeira(DO_DIA.format(new Date(`${dia}T00:00:00Z`)))}, ${diaEMes(dia)}`;

// "domingo, 27/12, 18:00"
export const diaDaSemanaEHora = (iso: string): string => `${semFeira(DO_INSTANTE.format(new Date(iso)))}, ${diaEHora(iso)}`;

// "15:00"
export const hora = (iso: string): string => partes(iso).hora;

// "02/01, 15:00"
export function diaEHora(iso: string): string {
  const { diaEMes, hora } = partes(iso);
  return `${diaEMes}, ${hora}`;
}

// "02/01/2027"
export function data(iso: string): string {
  const { diaEMes, ano } = partes(iso);
  return `${diaEMes}/${ano}`;
}

// "02/01/2027, 15:00"
export const dataEHora = (iso: string): string => `${data(iso)}, ${partes(iso).hora}`;
