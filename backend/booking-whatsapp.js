const { query } = require('./db');

function configured() {
  return Boolean(
    process.env.WHATSAPP_ACCESS_TOKEN &&
    process.env.WHATSAPP_PHONE_NUMBER_ID &&
    process.env.WHATSAPP_GRAPH_VERSION &&
    process.env.WHATSAPP_BOOKING_TEMPLATE
  );
}

function recipient(phone) {
  if (typeof phone !== 'string') return null;
  const formatted = phone.replace(/[\s().-]/g, '');
  return /^\+[1-9]\d{7,14}$/.test(formatted) ? formatted.slice(1) : null;
}

function start(createGuestToken) {
  if (!configured()) return;
  let running = false;

  async function dispatch() {
    if (running) return;
    running = true;
    try {
      await query(`UPDATE booking_whatsapp_messages SET status = 'unknown'
        WHERE status = 'sending' AND next_attempt_at < now()`);
      const { rows: [message] } = await query(`
        WITH candidate AS (
          SELECT m.booking_id FROM booking_whatsapp_messages m
          JOIN bookings b ON b.id = m.booking_id
          WHERE m.status = 'pending' AND m.next_attempt_at <= now()
            AND b.status IN ('pending', 'confirmed') AND b.check_out >= CURRENT_DATE
          ORDER BY m.next_attempt_at, m.booking_id
          LIMIT 1 FOR UPDATE OF m SKIP LOCKED
        ), claimed AS (
          UPDATE booking_whatsapp_messages m
          SET status = 'sending', attempts = attempts + 1,
              next_attempt_at = now() + interval '2 minutes'
          FROM candidate WHERE m.booking_id = candidate.booking_id RETURNING m.*
        )
        SELECT claimed.*, b.guest_name, p.title,
               to_char(b.check_in, 'DD/MM/YYYY') AS check_in,
               to_char(b.check_out, 'DD/MM/YYYY') AS check_out
        FROM claimed JOIN bookings b ON b.id = claimed.booking_id
        JOIN properties p ON p.id = b.property_id`);
      if (!message) return;

      let status = 'unknown';
      let providerId = null;
      try {
        const url = new URL('https://graph.facebook.com');
        url.pathname = `/${process.env.WHATSAPP_GRAPH_VERSION}/${process.env.WHATSAPP_PHONE_NUMBER_ID}/messages`;
        const values = [message.guest_name || 'Huésped', message.title, message.check_in, message.check_out];
        const response = await fetch(url, {
          method: 'POST',
          signal: AbortSignal.timeout(10000),
          headers: {
            Authorization: `Bearer ${process.env.WHATSAPP_ACCESS_TOKEN}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: message.recipient,
            type: 'template',
            template: {
              name: process.env.WHATSAPP_BOOKING_TEMPLATE,
              language: { code: process.env.WHATSAPP_TEMPLATE_LANGUAGE || 'es' },
              components: [
                { type: 'body', parameters: values.map((text) => ({ type: 'text', text: text.replace(/\s+/g, ' ').trim() })) },
                { type: 'button', sub_type: 'url', index: '0',
                  parameters: [{ type: 'text', text: createGuestToken(message.booking_id) }] },
              ],
            },
          }),
        });
        if (response.ok) {
          const payload = await response.json();
          providerId = payload.messages?.[0]?.id || null;
          if (providerId) status = 'accepted';
        } else if (response.status === 429 && message.attempts < 4) {
          status = 'pending';
        } else if (response.status >= 400 && response.status < 500 && response.status !== 408) {
          status = 'failed';
        }
      } catch {
        // A lost response may follow an accepted send. Avoid a duplicate.
      }
      await query(`
        UPDATE booking_whatsapp_messages
        SET status = $2, provider_message_id = $3,
            next_attempt_at = now() + ($4::int * interval '1 minute')
        WHERE booking_id = $1 AND status = 'sending'`,
      [message.booking_id, status, providerId, 2 ** message.attempts]);
    } catch (error) {
      console.error('Booking WhatsApp dispatch failed:', error.code || error.name);
    } finally {
      running = false;
    }
  }

  void dispatch();
  setInterval(dispatch, 5000).unref();
}

module.exports = { configured, recipient, start };
