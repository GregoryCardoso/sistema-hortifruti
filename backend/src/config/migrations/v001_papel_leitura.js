// Fica sozinha: o papel vale para o servidor inteiro, e outro banco pode estar esperando por ele.
const sql = `
-- papéis valem para o servidor inteiro, e há mais de um banco nele
do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'app_leitura') then
    begin
      create role app_leitura nologin;
    exception when duplicate_object or unique_violation then null; -- outro banco criou agora
    end;
  end if;
  if exists (select 1 from pg_roles where rolname = 'app_leitura' and (rolsuper or rolbypassrls)) then
    raise exception 'O papel app_leitura não pode ser superusuário nem ignorar RLS.';
  end if;
  if not exists (
    select 1 from pg_auth_members
    where roleid = 'app_leitura'::regrole and member = current_user::regrole and set_option
  ) then
    begin
      grant app_leitura to current_user with inherit false, set true;
    exception when unique_violation then null;
    end;
  end if;
end $$;
`;

module.exports = { version: 1, name: 'papel_leitura', sql };
