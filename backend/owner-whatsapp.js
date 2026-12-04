const { query } = require('./db');

module.exports = function ownerWhatsAppRoutes(app, authenticateToken, requireRole, encrypt) {
  const owner = [authenticateToken, requireRole(['owner'])];

  app.get('/api/account/whatsapp', ...owner, async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    try {
      const { rows: [account] } = await query(
        `SELECT phone_number_id AS "phoneNumberId", display_phone AS "displayPhone",
          template_name AS "templateName", template_language AS language
         FROM owner_whatsapp_accounts WHERE owner_id=$1`, [req.user.id]);
      return res.json({ account: account ?? null, available: Boolean(process.env.WHATSAPP_GRAPH_VERSION) });
    } catch (error) {
      next(error);
    }
  });

  app.put('/api/account/whatsapp', ...owner, async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const version = process.env.WHATSAPP_GRAPH_VERSION;
    if (!/^v\d+\.\d+$/.test(version || '')) return res.status(503).json({ error: 'Rentasaas aún no tiene configurada la versión de WhatsApp Business' });
    const { phoneNumberId, accessToken, templateName, language } = req.body;
    if (typeof phoneNumberId !== 'string' || !/^\d{6,30}$/.test(phoneNumberId) ||
        typeof accessToken !== 'string' || !/^[A-Za-z0-9._~-]{16,4096}$/.test(accessToken) ||
        typeof templateName !== 'string' || !/^[a-z0-9_]{1,100}$/.test(templateName) ||
        typeof language !== 'string' || !/^[a-z]{2,3}(?:_[A-Z]{2})?$/.test(language)) {
      return res.status(400).json({ error: 'Revisa el ID de teléfono, token, plantilla e idioma' });
    }

    try {
      const response = await fetch(`https://graph.facebook.com/${version}/${phoneNumberId}?fields=display_phone_number`, {
        headers: { Authorization: `Bearer ${accessToken}` },
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      const data = await response.json();
      if (!response.ok || data.id !== phoneNumberId || typeof data.display_phone_number !== 'string') {
        return res.status(422).json({ error: 'Meta no pudo verificar ese número con el token proporcionado' });
      }
      await query(`INSERT INTO owner_whatsapp_accounts
          (owner_id, phone_number_id, display_phone, access_token_encrypted, template_name, template_language)
        VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (owner_id) DO UPDATE SET
          phone_number_id=EXCLUDED.phone_number_id, display_phone=EXCLUDED.display_phone,
          access_token_encrypted=EXCLUDED.access_token_encrypted, template_name=EXCLUDED.template_name,
          template_language=EXCLUDED.template_language`,
      [req.user.id, phoneNumberId, data.display_phone_number, encrypt(accessToken), templateName, language]);
      return res.json({ account: { phoneNumberId, displayPhone: data.display_phone_number, templateName, language }, available: true });
    } catch (error) {
      if (error.code === '23505') return res.status(409).json({ error: 'Ese número ya está conectado a otra cuenta' });
      if (['TimeoutError', 'TypeError', 'SyntaxError'].includes(error.name)) {
        return res.status(502).json({ error: 'No se pudo consultar Meta. Inténtalo de nuevo.' });
      }
      next(error);
    }
  });
};
