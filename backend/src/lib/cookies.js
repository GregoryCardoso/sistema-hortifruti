const DIA_MS = 24 * 60 * 60 * 1000;
const COMPUTADOR_LOCAL = ['localhost', '127.0.0.1', '[::1]'];

// `sessao` dá acesso. `aparelho` só mostra que este aparelho já entrou na conta, para o limite de tentativas.
const COOKIES = {
  sessao: { path: '/', maxAge: 30 * DIA_MS },
  aparelho: { path: '/api/sessao', maxAge: 365 * DIA_MS },
};

const ehLocal = (req) => COMPUTADOR_LOCAL.includes(req.hostname);

function opcoes(req, nome) {
  // O navegador recusaria um cookie Secure em http. Só o próprio computador pode ficar sem ele.
  return { ...COOKIES[nome], httpOnly: true, sameSite: 'lax', secure: req.secure || !ehLocal(req) };
}

function lerCookie(req, nome) {
  for (const parte of (req.headers.cookie ?? '').split(';')) {
    const igual = parte.indexOf('=');
    if (igual > 0 && parte.slice(0, igual).trim() === nome) return parte.slice(igual + 1).trim() || undefined;
  }
  return undefined;
}

function gravarSessao(req, res, token) {
  for (const nome of Object.keys(COOKIES)) res.cookie(nome, token, opcoes(req, nome));
}

// O `aparelho` fica.
function apagarSessao(req, res) {
  res.clearCookie('sessao', opcoes(req, 'sessao'));
}

module.exports = { apagarSessao, ehLocal, gravarSessao, lerCookie };
