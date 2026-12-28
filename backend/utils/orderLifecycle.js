const pool = require("../config/db");

let ready;
async function install() {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    // Serialize first installation across serverless instances.
    await client.query("SELECT pg_advisory_xact_lock(731905, 1)");
    const { rows } = await client.query(`
      SELECT to_regclass('admin_order_reads') IS NOT NULL AS installed
    `);
    if (!rows[0].installed) {
      // Existing rows have no reliable payment date. Give them a full month.
      await client.query(`
        ALTER TABLE orders ADD COLUMN IF NOT EXISTS payment_status_since
          TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP;

        CREATE OR REPLACE FUNCTION track_order_payment_status()
        RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF NEW.payment_status IS DISTINCT FROM OLD.payment_status THEN
            NEW.payment_status_since := CURRENT_TIMESTAMP;
          END IF;
          RETURN NEW;
        END;
        $$;

        CREATE TRIGGER orders_payment_status_changed
          BEFORE UPDATE OF payment_status ON orders
          FOR EACH ROW EXECUTE FUNCTION track_order_payment_status();

        CREATE TABLE admin_order_reads (
          admin_id BIGINT NOT NULL REFERENCES admin(id) ON DELETE CASCADE,
          order_id BIGINT NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
          PRIMARY KEY (admin_id, order_id)
        );
      `);
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

function ensureLifecycle() {
  if (!ready) ready = install().catch(error => {
    ready = null;
    throw error;
  });
  return ready;
}

async function prepareOrders(req, res, next) {
  await ensureLifecycle();
  next();
}

async function markRead(req, res) {
  const ids = req.body?.ids;
  if (!Array.isArray(ids) || !ids.length || ids.length > 500 ||
      ids.some(id => typeof id !== "string" || !/^[1-9]\d{0,18}$/.test(id) ||
        BigInt(id) > 9223372036854775807n)) {
    return res.status(400).json({ success: false, message: "Некоректні номери замовлень" });
  }
  // Only acknowledge rows actually displayed, never a concurrent arrival.
  await pool.query(`
    INSERT INTO admin_order_reads (admin_id, order_id)
    SELECT $1, id FROM orders WHERE id = ANY($2::bigint[]) AND status = 'new'
    ON CONFLICT DO NOTHING
  `, [req.admin.id, ids]);
  res.json({ success: true });
}

async function cleanupOrders(req, res) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.get("authorization") !== "Bearer " + secret ||
      (process.env.VERCEL_ENV && process.env.VERCEL_ENV !== "production")) {
    return res.sendStatus(401);
  }
  await ensureLifecycle();
  // One Kyiv calendar month. Order lines and read receipts cascade, products stay.
  const result = await pool.query(`
    DELETE FROM orders
    WHERE payment_status IN ('paid', 'refunded')
      AND (((payment_status_since AT TIME ZONE 'Europe/Kyiv') + INTERVAL '1 month')
           AT TIME ZONE 'Europe/Kyiv') <= CURRENT_TIMESTAMP
  `);
  res.json({ success: true, deleted: result.rowCount });
}

module.exports = { prepareOrders, markRead, cleanupOrders };
