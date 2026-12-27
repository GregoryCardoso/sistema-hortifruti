'use client';

import AbrirCliente from '../AbrirCliente';
import FormularioDoCliente from '../FormularioDoCliente';

export default function EditarCliente() {
  return <AbrirCliente>{(cliente, verComoFicou) => <FormularioDoCliente cliente={cliente} verComoFicou={verComoFicou} />}</AbrirCliente>;
}
