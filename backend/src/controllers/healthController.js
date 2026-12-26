const healthService = require('../services/healthService');

async function get(req, res) {
  const { pool, now } = req.app.locals;
  const data = await healthService.checkHealth(pool, { now });
  res.json({ success: true, data });
}

module.exports = { get };
