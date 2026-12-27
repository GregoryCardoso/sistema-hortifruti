// Datas para mostrar, sempre no horário do Brasil, seja qual for o do aparelho.
const FORMATO = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});

// Montado por partes: a pontuação entre data e hora muda de um navegador para outro.
function partes(iso: string) {
  const { day, month, year, hour, minute } = Object.fromEntries(FORMATO.formatToParts(new Date(iso)).map(({ type, value }) => [type, value]));
  return { diaEMes: `${day}/${month}`, ano: year, hora: `${hour}:${minute}` };
}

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
