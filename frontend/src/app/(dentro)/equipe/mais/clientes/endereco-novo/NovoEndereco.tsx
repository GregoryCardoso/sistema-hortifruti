'use client';

import AbrirCliente from '../AbrirCliente';
import FormularioDoEndereco from '../FormularioDoEndereco';

export default function NovoEndereco() {
  return <AbrirCliente>{(cliente) => <FormularioDoEndereco clienteId={cliente.id} />}</AbrirCliente>;
}
