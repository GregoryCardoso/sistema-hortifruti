// Dois admins com Configurações aberta: quem salva por último não apaga sem ver o que o outro mudou. O RLS e quem lê não mudam.
const sql = String.raw`
alter table configuracoes add column versao int not null default 1;
`;

module.exports = { version: 26, name: 'versao_das_configuracoes', sql };
