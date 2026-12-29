import { NaoEncontrado } from '@/components/Consulta';
import { NOTAS } from '@/lib/telas';
import { ApiRequestError } from '@/services/api';

export const notaSumiu = (erro: Error | null) => erro instanceof ApiRequestError && erro.code === 'NOTA_NAO_ENCONTRADA';

export const NotaNaoEncontrada = () => <NaoEncontrado texto="Nota não encontrada." caminho={NOTAS} acao="Ver notas" />;
