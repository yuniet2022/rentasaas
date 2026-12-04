const { query } = require('./db');

const providers = {
  paypal: { currency: 'USD', hosts: ['www.paypal.com', 'paypal.com'] },
  mercadopago: { currency: 'CLP', hosts: ['mpago.la', 'www.mercadopago.cl', 'mercadopago.cl', 'link.mercadopago.cl'] },
  webpay: { currency: 'CLP', hosts: ['www.webpay.cl', 'webpay.cl'] },
};

const eligible = `b.status='confirmed' AND b.check_out >= CURRENT_DATE AND b.total_price > 0
  AND p.archived_at IS NULL
  AND (b.source='direct' OR (b.source='booking' AND b.payment_collector='lodging'))
  AND NOT EXISTS (SELECT 1 FROM payments WHERE booking_id=b.id AND status IN ('pending','completed'))
  AND NOT EXISTS (SELECT 1 FROM guest_stripe_checkouts
    WHERE booking_id=b.id AND mode='live' AND state='pending')`;

function validateLink(provider, rawUrl) {
  if (typeof rawUrl !== 'string' || rawUrl.length > 1500) return null;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== 'https:' || url.port || url.username || url.password || url.hash ||
        !providers[provider].hosts.includes(url.hostname)) return null;
    const validPath = {
      paypal: /^\/ncp\/payment\/[A-Za-z0-9]+\/?$/,
      mercadopago: url.hostname === 'mpago.la' ? /^\/[A-Za-z0-9]+\/?$/ : /^\/(?:checkout\/v1\/redirect|link-de-pago\/[^/]+)\/?$/,
      webpay: /^\/(?:portalpagodirecto\/pages\/institucion\.jsf|form-pay\/[A-Za-z0-9_-]+)\/?$/,
    };
    if (!validPath[provider].test(url.pathname)) return null;
    if ((url.hostname === 'mpago.la' || url.pathname.startsWith('/form-pay/')) && url.search) return null;
    if (provider === 'mercadopago' && url.hostname !== 'mpago.la' &&
        [...url.searchParams.keys()].some(key => key !== 'pref_id')) return null;
    if (provider === 'paypal' && url.search) return null;
    if (provider === 'webpay' && /^\/portalpagodirecto\//.test(url.pathname)) {
      if (!/^\d+$/.test(url.searchParams.get('idEstablecimiento') || '') ||
          url.searchParams.getAll('idEstablecimiento').length !== 1 || url.searchParams.getAll('idLink').length > 1 ||
          [...url.searchParams.keys()].some(key => !['idEstablecimiento', 'idLink'].includes(key))) return null;
    }
    return url.href;
  } catch {
    return null;
  }
}

async function guestLinks(bookingId) {
  const { rows } = await query(
    `SELECT l.provider,l.url FROM booking_payment_links l
      JOIN bookings b ON b.id=l.booking_id JOIN properties p ON p.id=b.property_id
      WHERE b.id=$1 AND p.owner_id=l.owner_id AND (${eligible})
        AND (CASE l.provider WHEN 'paypal' THEN 'USD' ELSE 'CLP' END)=b.charge_currency
      ORDER BY l.provider`, [bookingId]);
  return rows.filter(link => validateLink(link.provider, link.url));
}

function routes(app, authenticateToken, requireRole) {
  const ownerOnly = [authenticateToken, requireRole(['owner'])];
  app.put('/api/bookings/:id/payment-links/:provider', ...ownerOnly, async (req, res, next) => {
    const { provider } = req.params;
    const id = Number(req.params.id);
    if (!Object.hasOwn(providers, provider) || !Number.isInteger(id) || id <= 0 || id > 2147483647) {
      return res.status(400).json({ error: 'Reserva o método inválido' });
    }
    const { url } = req.body ?? {};
    const cleanUrl = url === null ? null : validateLink(provider, url);
    if (url !== null && !cleanUrl) return res.status(400).json({ error: 'Pega un enlace oficial de cobro generado por ese proveedor' });
    try {
      if (cleanUrl === null) {
        await query(`DELETE FROM booking_payment_links l USING bookings b, properties p
          WHERE l.booking_id=b.id AND p.id=b.property_id AND b.id=$1 AND p.owner_id=$2 AND l.provider=$3`,
        [id, req.user.id, provider]);
      } else {
        const updated = await query(
          `INSERT INTO booking_payment_links (booking_id,owner_id,provider,url)
           SELECT b.id,p.owner_id,$3,$4 FROM bookings b JOIN properties p ON p.id=b.property_id
           WHERE b.id=$1 AND p.owner_id=$2 AND b.charge_currency=$5
             AND (${eligible})
           ON CONFLICT (booking_id,provider) DO UPDATE SET owner_id=EXCLUDED.owner_id,url=EXCLUDED.url`,
          [id, req.user.id, provider, cleanUrl, providers[provider].currency]);
        if (!updated.rowCount) return res.status(409).json({ error: 'Este método no está disponible para la reserva o su moneda' });
      }
      return res.json({ provider, url: cleanUrl });
    } catch (error) {
      next(error);
    }
  });
}

module.exports = { guestLinks, routes };
