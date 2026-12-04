const { randomUUID } = require('node:crypto');
const { pool, query } = require('./db');

module.exports = function guestStripe(stripe) {
  const live = process.env.STRIPE_SECRET_KEY?.startsWith('sk_live_') === true;
  const mode = live ? 'live' : 'test';
  const webhookSecret = process.env.STRIPE_CONNECT_WEBHOOK_SECRET;
  const enabled = Boolean(stripe && (!live || (process.env.STRIPE_GUEST_LIVE_ENABLED === 'true' && webhookSecret?.startsWith('whsec_'))) &&
    process.env.STRIPE_CONNECT_ENABLED === 'true' && process.env.STRIPE_GUEST_CHECKOUT_ENABLED === 'true' &&
    process.env.FRONTEND_URL);
  const eligible = `b.status='confirmed' AND b.check_out >= CURRENT_DATE AND b.total_price > 0
    AND b.charge_currency IN ('USD','CLP')
    AND (b.source='direct' OR (b.source='booking' AND b.payment_collector='lodging'))
    AND NOT EXISTS (SELECT 1 FROM payments WHERE booking_id=b.id AND status IN ('pending','completed'))`;

  async function available(id) {
    if (!enabled) return false;
    const { rowCount } = await query(
      `SELECT 1 FROM bookings b JOIN properties p ON b.property_id=p.id
       JOIN owner_stripe_accounts a ON a.owner_id=p.owner_id AND a.mode=$2
       WHERE b.id=$1 AND p.archived_at IS NULL AND (${eligible})
         AND NOT EXISTS (SELECT 1 FROM guest_stripe_checkouts WHERE booking_id=b.id AND mode=$2 AND state='paid')`, [id, mode]);
    return rowCount > 0;
  }

  async function settle(db, attempt, session) {
    if (session.payment_status === 'paid') {
      if (session.id !== attempt.session_id || session.client_reference_id !== String(attempt.booking_id) ||
          session.amount_total !== attempt.amount_minor || session.currency !== attempt.currency.toLowerCase() ||
          typeof session.payment_intent !== 'string' || !session.payment_intent.startsWith('pi_') || session.livemode !== live) {
        throw new Error('Stripe Checkout payment details differ from reservation');
      }
      if (live) {
        const amount = attempt.currency === 'CLP' ? attempt.amount_minor : attempt.amount_minor / 100;
        await db.query(
          `INSERT INTO payments (booking_id, amount, currency, provider, provider_transaction_id, status, paid_at)
           VALUES ($1,$2,$3,'stripe',$4,'completed',now())`,
          [attempt.booking_id, amount, attempt.currency, session.payment_intent]);
      }
      await db.query(
        "UPDATE guest_stripe_checkouts SET state='paid', payment_intent_id=$3, checked_at=now() WHERE booking_id=$1 AND mode=$2",
        [attempt.booking_id, mode, session.payment_intent]);

      return 'paid';
    }
    const state = session.status === 'expired' ? 'expired' : 'pending';
    await db.query('UPDATE guest_stripe_checkouts SET state=$2, checked_at=now() WHERE booking_id=$1 AND mode=$3',
      [attempt.booking_id, state, mode]);
    return state;
  }

  async function open(id) {
    if (!enabled) return { code: 503, error: 'El cobro con Stripe aún no está habilitado' };
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const { rows: [booking] } = await db.query(
        `SELECT b.id, b.total_price, b.charge_currency, a.account_id
         FROM bookings b JOIN properties p ON b.property_id=p.id
         JOIN owner_stripe_accounts a ON a.owner_id=p.owner_id AND a.mode=$2
         WHERE b.id=$1 AND p.archived_at IS NULL AND (${eligible}) FOR UPDATE OF b`, [id, mode]);
      if (!booking) {
        await db.query('ROLLBACK');
        return { code: 409, error: 'Esta reserva no está disponible para cobrar' };
      }

      let { rows: [attempt] } = await db.query('SELECT * FROM guest_stripe_checkouts WHERE booking_id=$1 AND mode=$2 FOR UPDATE', [id, mode]);
      if (attempt?.state === 'pending' && attempt.session_id) {
        const session = await stripe.checkout.sessions.retrieve(attempt.session_id, { stripeAccount: attempt.account_id, timeout: 8000 });
        const state = await settle(db, attempt, session);
        if (state !== 'expired') {
          await db.query('COMMIT');
          if (state === 'paid') return { code: 409, error: 'El pago ya se confirmó. Actualiza la reserva.' };
          return session.status === 'open' && session.url ? { url: session.url } :
            { code: 409, error: 'Stripe todavía está verificando el pago' };
        }
        attempt = { ...attempt, state };
      }
      if (!attempt || attempt.state === 'expired') {
        const amount = Math.round(Number(booking.total_price) * (booking.charge_currency === 'CLP' ? 1 : 100));
        if (!Number.isSafeInteger(amount) || amount < 1 || amount > 99999999) {
          await db.query('ROLLBACK');
          return { code: 409, error: 'El importe supera el límite de Stripe' };
        }
        const account = await stripe.accounts.retrieve(booking.account_id, { timeout: 8000 });
        if (!account.charges_enabled || !account.payouts_enabled || account.capabilities?.card_payments !== 'active') {
          await db.query('ROLLBACK');
          return { code: 409, error: 'La cuenta Stripe del alojamiento aún no está habilitada para cobrar' };
        }
        const { rows: [saved] } = await db.query(
          `INSERT INTO guest_stripe_checkouts (booking_id,account_id,request_key,amount_minor,currency,mode)
           VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT (booking_id,mode) DO UPDATE
           SET account_id=EXCLUDED.account_id, request_key=EXCLUDED.request_key, amount_minor=EXCLUDED.amount_minor,
             currency=EXCLUDED.currency, session_id=NULL, state='pending', created_at=now(), checked_at=now()
           RETURNING *`,
          [id, booking.account_id, randomUUID(), amount, booking.charge_currency, mode]);
        attempt = saved;
      }
      await db.query('COMMIT');
      if (attempt.state !== 'pending' || attempt.session_id || Date.now() - new Date(attempt.created_at).getTime() > 23 * 3600000) {
        return { code: 409, error: 'El intento de pago requiere revisión' };
      }
      const returnUrl = new URL('/reserva', process.env.FRONTEND_URL).href;
      const session = await stripe.checkout.sessions.create({
        mode: 'payment',
        payment_method_types: ['card'],
        client_reference_id: String(id),
        line_items: [{ quantity: 1, price_data: {
          currency: attempt.currency.toLowerCase(),
          unit_amount: attempt.amount_minor,
          product_data: { name: 'Reserva de alojamiento' },
        } }],
        success_url: returnUrl,
        cancel_url: returnUrl,
      }, { stripeAccount: attempt.account_id, idempotencyKey: attempt.request_key, timeout: 8000 });
      const savedSession = await db.query(
        `UPDATE guest_stripe_checkouts SET session_id=$3 WHERE booking_id=$1 AND request_key=$2
         AND state='pending' AND (session_id IS NULL OR session_id=$3)`, [id, attempt.request_key, session.id]);
      if (!savedSession.rowCount || !session.url) return { code: 409, error: 'Stripe aún está verificando el pago' };
      return { url: session.url };
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      db.release();
    }
  }

  async function reconcile() {
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      const { rows: [attempt] } = await db.query(`SELECT * FROM guest_stripe_checkouts
        WHERE mode=$1 AND state='pending' AND session_id IS NOT NULL AND checked_at < now()-interval '20 seconds'
        ORDER BY checked_at LIMIT 1 FOR UPDATE SKIP LOCKED`, [mode]);
      if (attempt) {
        try {
          const session = await stripe.checkout.sessions.retrieve(attempt.session_id,
            { stripeAccount: attempt.account_id, timeout: 8000 });
          await settle(db, attempt, session);
        } catch (error) {
          console.warn('Stripe guest reconciliation:', error.code || error.name);
          await db.query('UPDATE guest_stripe_checkouts SET checked_at=now() WHERE booking_id=$1 AND mode=$2', [attempt.booking_id, mode]);
        }
      }
      await db.query('COMMIT');
    } catch (error) {
      await db.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      db.release();
    }
  }

  async function status(id) {
    if (!enabled) return null;
    const { rows: [attempt] } = await query(
      'SELECT state FROM guest_stripe_checkouts WHERE booking_id=$1 AND mode=$2', [id, mode]);
    return attempt?.state ?? null;
  }

  async function webhook(req, res, next) {
    if (!stripe || !webhookSecret) return res.sendStatus(503);
    let event;
    try {
      event = stripe.webhooks.constructEvent(req.body, req.get('stripe-signature'), webhookSecret);
    } catch {
      return res.status(400).json({ error: 'Firma de Stripe inválida' });
    }
    if (event.livemode !== live || !event.account) return res.sendStatus(200);
    const object = event.data.object;
    try {
      if (live && event.type === 'charge.refunded' && object.refunded === true) {
        await query(`UPDATE payments p SET status='refunded', updated_at=now()
          FROM guest_stripe_checkouts g
          WHERE g.account_id=$1 AND g.payment_intent_id=$2 AND g.mode='live' AND g.booking_id=p.booking_id
            AND p.provider='stripe' AND p.provider_transaction_id=g.payment_intent_id AND p.status='completed'`,
        [event.account, object.payment_intent]);
      } else if (['checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.expired'].includes(event.type)) {
        const db = await pool.connect();
        try {
          await db.query('BEGIN');
          const { rows: [attempt] } = await db.query(`SELECT * FROM guest_stripe_checkouts
            WHERE session_id=$1 AND account_id=$2 AND mode=$3 AND state='pending' FOR UPDATE`,
          [object.id, event.account, mode]);
          if (attempt) await settle(db, attempt, object);
          await db.query('COMMIT');
        } catch (error) {
          await db.query('ROLLBACK').catch(() => {});
          throw error;
        } finally {
          db.release();
        }
      }
      return res.sendStatus(200);
    } catch (error) {
      next(error);
    }
  }

  if (enabled) {
    let running = false;
    setInterval(async () => {
      if (running) return;
      running = true;
      try { await reconcile(); } catch (error) { console.warn('Stripe guest reconciliation:', error.code || error.name); }
      finally { running = false; }
    }, 3000).unref();
  }
  return { available, open, status, mode, webhook, enabled };
};
