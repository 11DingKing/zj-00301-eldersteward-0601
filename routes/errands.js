const express = require("express");
const router = express.Router();
const db = require("../models/db");

const statusTextMap = {
  pending: "待接单",
  accepted: "已接单",
  purchasing: "采购中",
  delivered: "已送达",
  cancelled: "已取消",
};

const buildOrderDetail = (row) => {
  if (!row) return null;
  return {
    ...row,
    status_text: statusTextMap[row.status] || row.status,
    is_fully_fulfilled: row.is_fully_fulfilled === 1,
  };
};

router.get("/", (req, res) => {
  const {
    elder_id,
    steward_id,
    village_id,
    status,
    submitted_by,
    plan_id,
    visit_record_id,
    date_from,
    date_to,
  } = req.query;

  let sql = `
    SELECT eo.*,
      e.name as elder_name, e.age as elder_age, e.phone as elder_phone,
      e.address as elder_address,
      v.name as village_name,
      s.name as steward_name, s.phone as steward_phone,
      (SELECT COUNT(*) FROM errand_items WHERE errand_order_id = eo.id) as item_count,
      (SELECT COUNT(*) FROM errand_items WHERE errand_order_id = eo.id AND is_fulfilled = 1) as fulfilled_count
    FROM errand_orders eo
    LEFT JOIN elders e ON eo.elder_id = e.id
    LEFT JOIN villages v ON e.village_id = v.id
    LEFT JOIN stewards s ON eo.steward_id = s.id
    WHERE 1=1
  `;
  const params = [];

  if (elder_id) {
    sql += " AND eo.elder_id = ?";
    params.push(elder_id);
  }
  if (steward_id) {
    sql += " AND eo.steward_id = ?";
    params.push(steward_id);
  }
  if (village_id) {
    sql += " AND e.village_id = ?";
    params.push(village_id);
  }
  if (status) {
    sql += " AND eo.status = ?";
    params.push(status);
  }
  if (submitted_by) {
    sql += " AND eo.submitted_by = ?";
    params.push(submitted_by);
  }
  if (plan_id) {
    sql += " AND eo.plan_id = ?";
    params.push(plan_id);
  }
  if (visit_record_id) {
    sql += " AND eo.visit_record_id = ?";
    params.push(visit_record_id);
  }
  if (date_from) {
    sql += " AND DATE(eo.created_at) >= ?";
    params.push(date_from);
  }
  if (date_to) {
    sql += " AND DATE(eo.created_at) <= ?";
    params.push(date_to);
  }

  sql += " ORDER BY eo.created_at DESC";

  const rows = db.prepare(sql).all(...params);
  const data = rows.map((r) => buildOrderDetail(r));

  res.json({ code: 0, data, total: data.length });
});

router.get("/:id", (req, res) => {
  const row = db
    .prepare(
      `
    SELECT eo.*,
      e.name as elder_name, e.age as elder_age, e.gender as elder_gender,
      e.phone as elder_phone, e.address as elder_address,
      e.is_living_alone, e.attention_level,
      v.name as village_name,
      s.name as steward_name, s.phone as steward_phone,
      vp.plan_date, vp.time_slot, vp.status as plan_status,
      vr.visit_date
    FROM errand_orders eo
    LEFT JOIN elders e ON eo.elder_id = e.id
    LEFT JOIN villages v ON e.village_id = v.id
    LEFT JOIN stewards s ON eo.steward_id = s.id
    LEFT JOIN visit_plans vp ON eo.plan_id = vp.id
    LEFT JOIN visit_records vr ON eo.visit_record_id = vr.id
    WHERE eo.id = ?
  `,
    )
    .get(req.params.id);

  if (!row) return res.status(404).json({ code: 404, message: "代购单不存在" });

  const items = db
    .prepare("SELECT * FROM errand_items WHERE errand_order_id = ? ORDER BY id")
    .all(req.params.id);

  const data = buildOrderDetail(row);
  data.items = items.map((item) => ({
    ...item,
    is_fulfilled: item.is_fulfilled === 1,
  }));

  res.json({ code: 0, data });
});

router.post("/", (req, res) => {
  const {
    elder_id,
    submitted_by,
    submitter_name,
    submitter_phone,
    items,
    notes,
  } = req.body;

  if (!elder_id)
    return res.status(400).json({ code: 400, message: "老人ID必填" });
  if (!items || !items.length)
    return res.status(400).json({ code: 400, message: "代购清单不能为空" });

  const elder = db.prepare("SELECT * FROM elders WHERE id = ?").get(elder_id);
  if (!elder) return res.status(404).json({ code: 404, message: "老人不存在" });

  const totalBudget = items.reduce(
    (sum, item) => sum + (item.budget_price || 0),
    0,
  );

  const tx = db.transaction(() => {
    const orderResult = db
      .prepare(
        `
      INSERT INTO errand_orders (elder_id, submitted_by, submitter_name, submitter_phone, status, total_budget, total_actual, is_fully_fulfilled, notes)
      VALUES (?, ?, ?, ?, 'pending', ?, 0, 0, ?)
    `,
      )
      .run(
        elder_id,
        submitted_by || "elder",
        submitter_name || "",
        submitter_phone || "",
        totalBudget,
        notes || "",
      );

    const orderId = orderResult.lastInsertRowid;

    const insertItem = db.prepare(`
      INSERT INTO errand_items (errand_order_id, item_name, quantity, budget_price, is_fulfilled)
      VALUES (?, ?, ?, ?, 0)
    `);

    for (const item of items) {
      if (!item.item_name) continue;
      insertItem.run(
        orderId,
        item.item_name,
        item.quantity || "1",
        item.budget_price || 0,
      );
    }

    ensureErrandAccount(elder_id);

    return orderId;
  });

  const orderId = tx();

  res.json({
    code: 0,
    data: {
      id: orderId,
      total_budget: totalBudget,
      status: "pending",
    },
  });
});

router.put("/:id/accept", (req, res) => {
  const { steward_id, plan_id } = req.body;

  if (!steward_id)
    return res.status(400).json({ code: 400, message: "管家ID必填" });

  const existing = db
    .prepare("SELECT * FROM errand_orders WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "代购单不存在" });
  if (existing.status !== "pending")
    return res.status(400).json({ code: 400, message: "仅待接单状态可接单" });

  const steward = db
    .prepare("SELECT * FROM stewards WHERE id = ?")
    .get(steward_id);
  if (!steward)
    return res.status(404).json({ code: 404, message: "管家不存在" });

  if (plan_id) {
    const plan = db
      .prepare("SELECT * FROM visit_plans WHERE id = ?")
      .get(plan_id);
    if (!plan)
      return res.status(404).json({ code: 404, message: "上门计划不存在" });
  }

  db.prepare(
    `
    UPDATE errand_orders SET
      steward_id = ?, plan_id = COALESCE(?, plan_id),
      status = 'accepted', updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(steward_id, plan_id || null, req.params.id);

  res.json({ code: 0, message: "接单成功" });
});

router.put("/:id/start-purchase", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM errand_orders WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "代购单不存在" });
  if (!["accepted", "purchasing"].includes(existing.status))
    return res
      .status(400)
      .json({ code: 400, message: "仅已接单状态可开始采购" });

  db.prepare(
    `
    UPDATE errand_orders SET status = 'purchasing', updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(req.params.id);

  res.json({ code: 0, message: "已开始采购" });
});

router.put("/:id/fulfill", (req, res) => {
  const { items, visit_record_id, is_fully_fulfilled, unfulfilled_reason } =
    req.body;

  const existing = db
    .prepare("SELECT * FROM errand_orders WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "代购单不存在" });
  if (!["accepted", "purchasing"].includes(existing.status))
    return res
      .status(400)
      .json({ code: 400, message: "当前状态不可回填采购结果" });

  if (!items || !items.length)
    return res.status(400).json({ code: 400, message: "请填写采购明细回填" });

  const tx = db.transaction(() => {
    let totalActual = 0;
    let allFulfilled = true;

    const updateItem = db.prepare(`
      UPDATE errand_items SET
        actual_price = ?, is_fulfilled = ?, unfulfilled_reason = COALESCE(?, unfulfilled_reason), remark = COALESCE(?, remark)
      WHERE id = ? AND errand_order_id = ?
    `);

    for (const item of items) {
      const fulfilled = item.is_fulfilled !== false ? 1 : 0;
      if (!fulfilled) allFulfilled = false;
      totalActual += item.actual_price || 0;

      updateItem.run(
        item.actual_price !== undefined ? item.actual_price : null,
        fulfilled,
        item.unfulfilled_reason || null,
        item.remark || null,
        item.id,
        req.params.id,
      );
    }

    const finalFulfilled =
      is_fully_fulfilled !== undefined
        ? is_fully_fulfilled
          ? 1
          : 0
        : allFulfilled
          ? 1
          : 0;

    db.prepare(
      `
      UPDATE errand_orders SET
        total_actual = ?,
        is_fully_fulfilled = ?,
        unfulfilled_reason = COALESCE(?, unfulfilled_reason),
        visit_record_id = COALESCE(?, visit_record_id),
        status = 'delivered',
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(
      totalActual,
      finalFulfilled,
      unfulfilled_reason || null,
      visit_record_id || null,
      req.params.id,
    );

    const order = db
      .prepare("SELECT * FROM errand_orders WHERE id = ?")
      .get(req.params.id);

    if (totalActual > 0) {
      updateAccountOnPurchase(
        order.elder_id,
        req.params.id,
        totalActual,
        order.total_budget,
      );
    }

    return { total_actual: totalActual, is_fully_fulfilled: finalFulfilled };
  });

  const result = tx();

  res.json({
    code: 0,
    message: "采购回填完成",
    data: result,
  });
});

router.put("/:id/cancel", (req, res) => {
  const { reason } = req.body;
  const existing = db
    .prepare("SELECT * FROM errand_orders WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "代购单不存在" });
  if (!["pending", "accepted"].includes(existing.status))
    return res.status(400).json({ code: 400, message: "当前状态不可取消" });

  db.prepare(
    `
    UPDATE errand_orders SET
      status = 'cancelled', unfulfilled_reason = COALESCE(?, unfulfilled_reason),
      updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(reason || "取消代购", req.params.id);

  res.json({ code: 0, message: "已取消" });
});

router.put("/:id/link-visit", (req, res) => {
  const { plan_id, visit_record_id } = req.body;

  const existing = db
    .prepare("SELECT * FROM errand_orders WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "代购单不存在" });

  if (plan_id) {
    const plan = db
      .prepare("SELECT * FROM visit_plans WHERE id = ?")
      .get(plan_id);
    if (!plan)
      return res.status(404).json({ code: 404, message: "上门计划不存在" });
  }
  if (visit_record_id) {
    const record = db
      .prepare("SELECT * FROM visit_records WHERE id = ?")
      .get(visit_record_id);
    if (!record)
      return res.status(404).json({ code: 404, message: "服务记录不存在" });
  }

  db.prepare(
    `
    UPDATE errand_orders SET
      plan_id = COALESCE(?, plan_id),
      visit_record_id = COALESCE(?, visit_record_id),
      updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(plan_id || null, visit_record_id || null, req.params.id);

  res.json({ code: 0, message: "关联成功" });
});

router.get("/:id/items", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM errand_orders WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "代购单不存在" });

  const items = db
    .prepare("SELECT * FROM errand_items WHERE errand_order_id = ? ORDER BY id")
    .all(req.params.id);

  res.json({
    code: 0,
    data: items.map((item) => ({
      ...item,
      is_fulfilled: item.is_fulfilled === 1,
    })),
  });
});

function ensureErrandAccount(elderId) {
  const existing = db
    .prepare("SELECT * FROM errand_accounts WHERE elder_id = ?")
    .get(elderId);
  if (!existing) {
    db.prepare(
      "INSERT INTO errand_accounts (elder_id, balance, total_paid, total_owed) VALUES (?, 0, 0, 0)",
    ).run(elderId);
  }
  return db
    .prepare("SELECT * FROM errand_accounts WHERE elder_id = ?")
    .get(elderId);
}

function updateAccountOnPurchase(elderId, orderId, totalActual, totalBudget) {
  ensureErrandAccount(elderId);

  db.prepare(
    `
    UPDATE errand_accounts SET
      total_owed = total_owed + ?,
      balance = balance - ?,
      updated_at = datetime('now', 'localtime')
    WHERE elder_id = ?
  `,
  ).run(totalActual, totalActual, elderId);

  db.prepare(
    `
    INSERT INTO errand_account_logs (elder_id, errand_order_id, amount, direction, log_type, description)
    VALUES (?, ?, ?, 'out', 'purchase', ?)
  `,
  ).run(elderId, orderId, totalActual, `代购消费 ¥${totalActual.toFixed(2)}`);
}

module.exports = router;
