import { pool } from '../../db/pool.mjs';
import { withTransaction } from '../../db/transaction.mjs';

export async function listActivePlans(db = pool) {
  const { rows } = await db.query(
    `SELECT p.id, p.code, p.name, p.description, p.amount_minor, p.currency, p.duration_days,
            COALESCE(array_agg(e.entitlement_code ORDER BY e.entitlement_code) FILTER (WHERE e.entitlement_code IS NOT NULL), '{}') AS entitlements
       FROM subscription_plans p LEFT JOIN plan_entitlements e ON e.plan_id = p.id
      WHERE p.is_active GROUP BY p.id ORDER BY p.sort_order, p.amount_minor`);
  return rows.map((r) => ({ code: r.code, name: r.name, description: r.description, amountMinor: Number(r.amount_minor), currency: r.currency, durationDays: r.duration_days, entitlements: r.entitlements }));
}

/** Upserts plans from the validated file. A changed price or duration bumps price_version; old orders keep their own snapshot. */
export async function syncPlans(plans) {
  return withTransaction(async (client) => {
    const result = { created: 0, updated: 0, unchanged: 0 };
    for (const plan of plans) {
      const existing = await client.query('SELECT * FROM subscription_plans WHERE code = $1 FOR UPDATE', [plan.code]);
      let planId;
      if (!existing.rowCount) {
        const ins = await client.query(
          `INSERT INTO subscription_plans(code,name,description,amount_minor,duration_days,is_active,sort_order) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
          [plan.code, plan.name, plan.description ?? null, plan.amountMinor, plan.durationDays, plan.isActive, plan.sortOrder]);
        planId = ins.rows[0].id; result.created += 1;
      } else {
        const row = existing.rows[0]; planId = row.id;
        const priceChanged = Number(row.amount_minor) !== plan.amountMinor || row.duration_days !== plan.durationDays;
        const changed = priceChanged || row.name !== plan.name || (row.description ?? null) !== (plan.description ?? null) || row.is_active !== plan.isActive || row.sort_order !== plan.sortOrder;
        if (changed) {
          await client.query(
            `UPDATE subscription_plans SET name=$2, description=$3, amount_minor=$4, duration_days=$5, is_active=$6, sort_order=$7, price_version = price_version + $8, updated_at = NOW() WHERE id=$1`,
            [planId, plan.name, plan.description ?? null, plan.amountMinor, plan.durationDays, plan.isActive, plan.sortOrder, priceChanged ? 1 : 0]);
          result.updated += 1;
        } else result.unchanged += 1;
      }
      await client.query('DELETE FROM plan_entitlements WHERE plan_id = $1 AND NOT (entitlement_code = ANY($2))', [planId, plan.entitlements]);
      for (const code of plan.entitlements) await client.query('INSERT INTO plan_entitlements(plan_id, entitlement_code) VALUES ($1,$2) ON CONFLICT DO NOTHING', [planId, code]);
    }
    return result;
  });
}
