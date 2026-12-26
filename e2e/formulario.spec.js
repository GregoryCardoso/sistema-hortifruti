// Fatia 1.1: Entrar e Convite usam o mesmo formulário dos cadastros. Foco e teclado depois de erro, Enter, toque duplo e campos presos durante o envio.
const { test, expect } = require('@playwright/test');
const { TEXTOS, abrirServidor, conferirTamanhos } = require('./helpers');
const { SENHA, abrirContas, botaoEntrar, botaoSalvar, campoSenha, estaDentro } = require('./contas');

let contas;
let servidor;
test.beforeAll(async () => {
  contas = await abrirContas();
});
test.afterAll(() => contas?.banco.apagar());
// Um servidor por teste: o limite de tentativas começa do zero.
test.beforeEach(async () => {
  servidor = await abrirServidor({ pool: contas.banco.pool });
});
test.afterEach(async ({ context }) => {
  await context.close();
  await servidor.fechar();
});
const alerta = (page) => page.getByRole('main').getByRole('alert');
const telefone = (page) => page.getByLabel('Telefone com DDD');
function segurar(url) {
  const presas = [];
  servidor.antes = (req, res) => req.method === 'POST' && req.url === url && presas.push([req, res]) > 0;
  return { presas, soltar: () => { servidor.antes = null; for (const [req, res] of presas.splice(0)) servidor.responder(req, res); } };
}
const preso = (alvo) => alvo.evaluate((el) => el.closest('[inert]') !== null);

test('Entrar, com Enter: um envio só, campos presos, e depois do erro o cursor volta para a senha, pronto para corrigir', async ({ page }) => {
  const pessoa = await contas.convidar('Rosa', 'cliente');
  await contas.criarPelaApi(servidor.url, pessoa);
  await page.goto(`${servidor.url}/entrar/`);
  await telefone(page).fill(pessoa.telefone);
  await campoSenha(page).fill('senha errad');
  for (let vez = 0; vez < 3; vez += 1) {
    const { presas, soltar } = segurar('/api/sessao');
    await campoSenha(page).press('a');
    await page.keyboard.press('Enter');
    await expect(botaoEntrar(page)).toHaveAttribute('aria-busy', 'true');
    await expect(botaoEntrar(page)).toBeFocused();
    expect([await preso(telefone(page)), await preso(campoSenha(page)), await preso(page.getByRole('button', { name: 'Mostrar senha' })), await preso(botaoEntrar(page))]).toEqual([true, true, true, false]);
    // Digitar e repetir Enter enquanto envia não muda nada nem envia de novo.
    await page.keyboard.type('zz');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Space');
    await page.waitForTimeout(100);
    expect(presas).toHaveLength(1);
    await expect(alerta(page)).toHaveCount(0);
    soltar();
    await expect(alerta(page)).toHaveText('Telefone ou senha errados.');
    await expect(campoSenha(page)).toBeFocused();
    await expect(campoSenha(page)).toHaveValue(`senha errad${'a'.repeat(vez + 1)}`);
    await expect(telefone(page)).toHaveValue(pessoa.telefone);
  }
  await conferirTamanhos(page);
  await campoSenha(page).fill(SENHA);
  await page.keyboard.press('Enter');
  await estaDentro(page, pessoa);
});

test('Entrar: erro do campo leva o foco ao campo, vindo do botão ou de outro campo; o geral deixa o foco no botão tocado', async ({ page, context }) => {
  await page.goto(`${servidor.url}/entrar/`);
  // Vazio, com Enter e com toque: nada é enviado.
  await campoSenha(page).focus();
  await page.keyboard.press('Enter');
  await expect(telefone(page)).toBeFocused();
  await telefone(page).fill('90000');
  await botaoEntrar(page).tap();
  await expect(campoSenha(page)).toBeFocused();
  expect(servidor.pedidos.filter((p) => p.metodo === 'POST')).toEqual([]);

  await campoSenha(page).fill('qualquer');
  await page.keyboard.press('Enter');
  await expect(telefone(page)).toHaveAccessibleDescription('Digite o telefone com DDD.');
  await expect(telefone(page)).toBeFocused();
  await botaoEntrar(page).tap();
  await expect(botaoEntrar(page)).not.toHaveAttribute('aria-busy', 'true');
  await expect(telefone(page)).toBeFocused();

  await telefone(page).fill('10955554444');
  await context.setOffline(true);
  await botaoEntrar(page).tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(botaoEntrar(page)).toBeFocused();
  // "Mostrar senha" continua como estava, e o botão volta a responder.
  await page.getByRole('button', { name: 'Mostrar senha' }).tap();
  await botaoEntrar(page).tap();
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(campoSenha(page)).toHaveAttribute('type', 'text');
  await context.setOffline(false);
  await botaoEntrar(page).tap();
  await expect(alerta(page)).toHaveText('Telefone ou senha errados.');
});

test('Convite, com Enter: senha recusada e falha de rede devolvem o cursor, um envio só, e a senha não se perde', async ({ page, context }) => {
  const pessoa = await contas.convidar('Téo', 'funcionario');
  await page.goto(servidor.url + pessoa.caminho);
  await campoSenha(page).fill('curta');
  await page.keyboard.press('Enter');
  await expect(campoSenha(page)).toHaveAccessibleDescription('Use pelo menos 8 caracteres. Pelo menos 8 caracteres.');
  await expect(campoSenha(page)).toBeFocused();
  await expect(campoSenha(page)).toHaveValue('curta');

  await context.setOffline(true);
  await campoSenha(page).fill(SENHA);
  await page.keyboard.press('Enter');
  await expect(alerta(page)).toHaveText(TEXTOS.semInternet);
  await expect(campoSenha(page)).toBeFocused();
  await expect(campoSenha(page)).toHaveValue(SENHA);
  await context.setOffline(false);

  const { presas, soltar } = segurar('/api/convites/usar');
  await page.keyboard.press('Enter');
  await expect(botaoSalvar(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await botaoSalvar(page).evaluate((b) => { b.click(); b.click(); });
  await page.waitForTimeout(100);
  expect(presas).toHaveLength(1);
  expect(await preso(campoSenha(page))).toBe(true);
  soltar();
  await estaDentro(page, pessoa);
});
