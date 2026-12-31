const express = require('express');
const { AppError } = require('../errors/AppError');

const TIPO = 'image/jpeg';

// O arquivo vem sozinho no corpo. Se é mesmo um JPEG, quem confere é o service.
function conferirTipo(req, res, next) {
  if (!Buffer.isBuffer(req.body)) {
    const tipo = (req.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (tipo !== TIPO) throw new AppError(415, 'TIPO_NAO_SUPORTADO', 'Tipo de envio não aceito.');
    // Sem corpo nenhum, o Express nem lê.
    req.body = Buffer.alloc(0);
  }
  next();
}

// A foto da entrega e a do comprovante, com 1600 px, podem passar de 1 MB.
// Usar depois de `exigirPapel`: quem não pode enviar não ocupa memória.
const receber = (limit) => [express.raw({ type: TIPO, limit }), conferirTipo];
const receberJpeg = receber('1mb');
const receberFotoDaEntrega = receber('3mb');
const receberComprovante = receber('3mb');

module.exports = { receberComprovante, receberFotoDaEntrega, receberJpeg };
