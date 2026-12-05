const { bot } = require('../bot');

module.exports = async (req, res) => {
  console.info('Telegram webhook endpoint request:', req.method, req.url);

  const send = (statusCode, body, contentType = 'application/json') => {
    res.statusCode = statusCode;
    res.setHeader('Content-Type', contentType);
    res.end(contentType === 'application/json' ? JSON.stringify(body) : body);
  };

  try {
    if (req.method === 'GET') {
      const host = process.env.VERCEL_PROJECT_PRODUCTION_URL
        || process.env.VERCEL_URL
        || req.headers.host;
      if (!host) {
        return send(500, { error: 'Vercel deployment URL topilmadi.' });
      }

      const webhookUrl = `https://${host}/api/bot`;
      await bot.telegram.setWebhook(webhookUrl);
      console.info('Telegram webhook registered:', webhookUrl);
      return send(200, { ok: true, webhook: webhookUrl });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return send(405, 'Method not allowed', 'text/plain');
    }

    if (!req.body || typeof req.body !== 'object') {
      return send(400, { error: 'Telegram update body noto‘g‘ri.' });
    }

    await bot.handleUpdate(req.body);
    return send(200, 'OK', 'text/plain');
  } catch (error) {
    console.error('Webhook xatoligi:', error);
    return send(500, 'Webhook error', 'text/plain');
  }
};
