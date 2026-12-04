const { pool, query } = require('./db');

function ownerStripeRoutes(app, authenticateToken, requireRole, stripe) {
  const mode = process.env.STRIPE_SECRET_KEY?.startsWith('sk_live_') ? 'live' : 'test';
  const configured = Boolean(stripe && process.env.STRIPE_CONNECT_ENABLED === 'true' && process.env.FRONTEND_URL);
  const middleware = [authenticateToken, requireRole(['owner'])];

  async function findAccount(ownerId) {
    const { rows: [saved] } = await query(
      'SELECT account_id FROM owner_stripe_accounts WHERE owner_id=$1 AND mode=$2', [ownerId, mode]);
    return saved?.account_id;
  }

  app.get('/api/account/stripe', ...middleware, async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!configured) return res.json({ state: 'unavailable' });
    try {
      const accountId = await findAccount(req.user.id);
      if (!accountId) return res.json({ mode, state: 'disconnected' });
      const account = await stripe.accounts.retrieve(accountId);
      return res.json({
        mode,
        state: account.charges_enabled && account.payouts_enabled
          ? 'verified' : account.details_submitted ? 'review' : 'incomplete',
      });
    } catch (error) {
      if (typeof error.type === 'string' && error.type.startsWith('Stripe')) {
        console.warn('Stripe Connect status failed:', error.code || error.type);
        return res.status(502).json({ error: 'No se pudo consultar Stripe. Inténtalo de nuevo.' });
      }
      next(error);
    }
  });

  app.post('/api/account/stripe/onboarding', ...middleware, async (req, res, next) => {
    res.set('Cache-Control', 'no-store');
    if (!configured) return res.status(503).json({ error: 'Stripe Connect aún no está habilitado en Rentasaas' });
    let db;
    try {
      const settingsUrl = new URL('/dashboard/settings', process.env.FRONTEND_URL);
      const returnUrl = new URL(settingsUrl);
      returnUrl.searchParams.set('stripe', 'return');
      const refreshUrl = new URL(settingsUrl);
      refreshUrl.searchParams.set('stripe', 'refresh');

      db = await pool.connect();
      await db.query('BEGIN');
      const { rows: [owner] } = await db.query(
        "SELECT email FROM users WHERE id=$1 AND role='owner' AND is_active FOR UPDATE", [req.user.id]);
      if (!owner) {
        await db.query('ROLLBACK');
        return res.status(404).json({ error: 'Cuenta de dueño no disponible' });
      }
      const { rows: [saved] } = await db.query(
        'SELECT account_id FROM owner_stripe_accounts WHERE owner_id=$1 AND mode=$2', [req.user.id, mode]);
      let accountId = saved?.account_id;
      if (!accountId) {
        const account = await stripe.accounts.create({
          type: 'express',
          email: owner.email,
          capabilities: { card_payments: { requested: true }, transfers: { requested: true } },
        }, { idempotencyKey: `rentasaas-connect-${req.user.id}-${mode}` });
        accountId = account.id;
        await db.query('INSERT INTO owner_stripe_accounts (owner_id,mode,account_id) VALUES ($1,$2,$3)',
          [req.user.id, mode, accountId]);
      }
      await db.query('COMMIT');
      db.release();
      db = null;

      const link = await stripe.accountLinks.create({
        account: accountId,
        type: 'account_onboarding',
        return_url: returnUrl.href,
        refresh_url: refreshUrl.href,
      });
      return res.json({ url: link.url });
    } catch (error) {
      if (db) await db.query('ROLLBACK').catch(() => {});
      if (typeof error.type === 'string' && error.type.startsWith('Stripe')) {
        console.warn('Stripe Connect onboarding failed:', error.code || error.type);
        return res.status(502).json({ error: 'Stripe no pudo abrir la configuración de la cuenta receptora' });
      }
      next(error);
    } finally {
      db?.release();
    }
  });
}

module.exports = ownerStripeRoutes;
