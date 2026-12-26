// Roda antes de cada arquivo de teste e antes de carregar o env.js.
process.env.NODE_ENV = 'test';
process.env.PGDATABASE = 'pedidos_teste';
