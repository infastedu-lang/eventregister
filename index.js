const botHandler = require('./api/bot');

module.exports = (req, res) => {
  const requestPath = new URL(req.url, 'https://eventregister.local').pathname;

  if (requestPath === '/api/bot' || (requestPath === '/' && req.method === 'GET')) {
    return botHandler(req, res);
  }

  res.statusCode = requestPath === '/' ? 200 : 404;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.end(
    requestPath === '/'
      ? 'INFAST event bot is online. Webhook: /api/bot'
      : 'Not found'
  );
};
