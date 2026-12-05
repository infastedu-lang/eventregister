const bot = require('../bot');

module.exports = async (req, res) => {
  try {
    if (req.method === 'GET') {
      const host = process.env.VERCEL_URL || req.headers.host;
      if (!host) {
        return res.status(500).json({ error: 'Vercel deployment URL topilmadi.' });
      }

      const webhookUrl = `https://${host}/api/bot`;
      await bot.telegram.setWebhook(webhookUrl);
      return res.status(200).json({ ok: true, webhook: webhookUrl });
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST');
      return res.status(405).send('Method not allowed');
    }

    if (!req.body || typeof req.body !== 'object') {
      return res.status(400).json({ error: 'Telegram update body noto‘g‘ri.' });
    }

    await bot.handleUpdate(req.body);
    return res.status(200).send('OK');
  } catch (error) {
    console.error('Webhook xatoligi:', error);
    return res.status(500).send('Webhook error');
  }
};
