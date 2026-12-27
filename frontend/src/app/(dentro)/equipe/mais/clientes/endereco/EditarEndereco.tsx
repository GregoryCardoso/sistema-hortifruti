'use client';

import { useSearchParams } from 'next/navigation';
import { NaoEncontrado } from '@/components/Consulta';
import { verCliente } from '@/lib/telas';
import AbrirCliente from '../AbrirCliente';
import FormularioDoEndereco from '../FormularioDoEndereco';

export default function EditarEndereco() {
  const id = useSearchParams().get('id');
  return (
    <AbrirCliente>
      {(cliente, verComoFicou) => {
        const endereco = cliente.enderecos.find((e) => e.id === id);
        if (!endereco) return <NaoEncontrado texto="Endereço não encontrado." caminho={verCliente(cliente.id)} acao="Ver cliente" />;
        return <FormularioDoEndereco key={endereco.id} clienteId={cliente.id} endereco={endereco} verComoFicou={verComoFicou} />;
      }}
    </AbrirCliente>
  );
}
