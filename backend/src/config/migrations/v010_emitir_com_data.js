// RN04 e RN16: ao emitir a nota, o admin pode mudar a data da entrega, e o histórico guarda as duas.
// RN66: ele pode ficar com duas notas no mesmo dia e endereço, se confirmar. Só a nota marcada escapa do índice.
// `notas_resumo` não foi recriada: ela não mostra a coluna nova, e nenhuma tela precisa dela.
const sql = String.raw`
alter table nota_historico
  add column data_antes date, -- só quando a emissão mudou a data da entrega
  add column data_depois date,
  add check (num_nonnulls(data_antes, data_depois) in (0, 2)),
  add check (data_antes <> data_depois);

-- o admin confirmou ter mais de uma nota no mesmo dia e endereço
alter table notas add column repetida_no_dia boolean not null default false;
drop index nota_unica_do_dia;
-- uma nota ativa por cliente, endereço e dia, fora a que o admin confirmou
create unique index nota_unica_do_dia
  on notas (cliente_id, endereco_id, data_entrega)
  where status in ('aberta', 'confirmada') and not repetida_no_dia;
`;

module.exports = { version: 10, name: 'emitir_com_data', sql };
