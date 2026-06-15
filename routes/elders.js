const express = require("express");
const router = express.Router();
const db = require("../models/db");
const {
  calculateAttentionLevel,
  rescheduleElderPlans,
} = require("../middleware/attention");

const freqTextMap = {
  daily: "每日1次",
  semiweekly: "每周3次",
  weekly: "每周1次",
  biweekly: "每2周1次",
};

const buildElderDetail = (row) => {
  if (!row) return null;
  const levelConfig = db
    .prepare("SELECT * FROM attention_level_configs WHERE level = ?")
    .get(row.attention_level);
  return {
    ...row,
    village_name: row.village_name,
    attention_level_name: levelConfig ? levelConfig.name : "未知",
    attention_level_desc: levelConfig ? levelConfig.description : "",
    required_visit_freq_text:
      freqTextMap[row.required_visit_freq] || row.required_visit_freq,
  };
};

router.get("/", (req, res) => {
  const { village_id, is_living_alone, attention_level, is_disabled, keyword } =
    req.query;
  let sql = `
    SELECT e.*, v.name as village_name, v.is_remote as village_is_remote, v.distance_km as village_distance
    FROM elders e LEFT JOIN villages v ON e.village_id = v.id 
    WHERE 1=1
  `;
  const params = [];

  if (village_id) {
    sql += " AND e.village_id = ?";
    params.push(village_id);
  }
  if (is_living_alone !== undefined) {
    sql += " AND e.is_living_alone = ?";
    params.push(is_living_alone === "true" || is_living_alone === "1" ? 1 : 0);
  }
  if (attention_level) {
    sql += " AND e.attention_level = ?";
    params.push(attention_level);
  }
  if (is_disabled !== undefined) {
    sql += " AND e.is_disabled = ?";
    params.push(is_disabled === "true" || is_disabled === "1" ? 1 : 0);
  }
  if (keyword) {
    sql += " AND (e.name LIKE ? OR e.phone LIKE ? OR e.address LIKE ?)";
    const like = `%${keyword}%`;
    params.push(like, like, like);
  }

  sql += " ORDER BY e.attention_level DESC, e.age DESC";

  const rows = db.prepare(sql).all(...params);
  const data = rows.map((r) => buildElderDetail(r));

  res.json({ code: 0, data, total: data.length });
});

router.get("/:id", (req, res) => {
  const row = db
    .prepare(
      `
    SELECT e.*, v.name as village_name, v.is_remote as village_is_remote, v.distance_km as village_distance
    FROM elders e LEFT JOIN villages v ON e.village_id = v.id 
    WHERE e.id = ?
  `,
    )
    .get(req.params.id);

  if (!row)
    return res.status(404).json({ code: 404, message: "老人档案不存在" });

  const lastVisit = db
    .prepare(
      `
    SELECT vr.*, vp.plan_date, s.name as steward_name
    FROM visit_records vr 
    LEFT JOIN visit_plans vp ON vr.plan_id = vp.id
    LEFT JOIN stewards s ON vr.steward_id = s.id
    WHERE vr.elder_id = ?
    ORDER BY vr.visit_date DESC LIMIT 1
  `,
    )
    .get(req.params.id);

  const pendingFollowups = db
    .prepare(
      `
    SELECT af.*
    FROM abnormal_followups af
    WHERE af.elder_id = ? AND af.status IN ('pending', 'in_progress')
    ORDER BY af.created_at DESC
  `,
    )
    .all(req.params.id);

  const data = buildElderDetail(row);
  data.last_visit = lastVisit || null;
  data.pending_followups = pendingFollowups;

  res.json({ code: 0, data });
});

router.post("/", (req, res) => {
  const {
    name,
    gender,
    age,
    id_card,
    phone,
    village_id,
    address,
    is_living_alone,
    is_advanced_age,
    is_disabled,
    disability_level,
    chronic_disease,
    notes,
  } = req.body;

  if (!name)
    return res.status(400).json({ code: 400, message: "姓名不能为空" });

  const levelResult = calculateAttentionLevel({
    is_living_alone: is_living_alone || 0,
    is_advanced_age: is_advanced_age || 0,
    is_disabled: is_disabled || 0,
    disability_level: disability_level || "",
  });

  const result = db
    .prepare(
      `
    INSERT INTO elders (name, gender, age, id_card, phone, village_id, address,
      is_living_alone, is_advanced_age, is_disabled, disability_level,
      chronic_disease, attention_level, required_visit_freq, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `,
    )
    .run(
      name,
      gender || "",
      age || null,
      id_card || "",
      phone || "",
      village_id || null,
      address || "",
      is_living_alone || 0,
      is_advanced_age || 0,
      is_disabled || 0,
      disability_level || "",
      chronic_disease || "",
      levelResult.level,
      levelResult.freq,
      notes || "",
    );

  res.json({
    code: 0,
    data: {
      id: result.lastInsertRowid,
      attention_level: levelResult.level,
      attention_level_label: levelResult.label,
      required_visit_freq: levelResult.freq,
    },
  });
});

router.put("/:id", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM elders WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "老人档案不存在" });

  const {
    name,
    gender,
    age,
    id_card,
    phone,
    village_id,
    address,
    is_living_alone,
    is_advanced_age,
    is_disabled,
    disability_level,
    chronic_disease,
    notes,
  } = req.body;

  const newLivingAlone =
    is_living_alone !== undefined ? is_living_alone : existing.is_living_alone;
  const newAdvancedAge =
    is_advanced_age !== undefined ? is_advanced_age : existing.is_advanced_age;
  const newDisabled =
    is_disabled !== undefined ? is_disabled : existing.is_disabled;
  const newDisabilityLevel =
    disability_level !== undefined
      ? disability_level
      : existing.disability_level;

  const levelResult = calculateAttentionLevel({
    is_living_alone: newLivingAlone,
    is_advanced_age: newAdvancedAge,
    is_disabled: newDisabled,
    disability_level: newDisabilityLevel,
  });

  db.prepare(
    `
    UPDATE elders SET
      name = ?, gender = ?, age = ?, id_card = ?, phone = ?, village_id = ?, address = ?,
      is_living_alone = ?, is_advanced_age = ?, is_disabled = ?, disability_level = ?,
      chronic_disease = ?, attention_level = ?, required_visit_freq = ?, notes = ?,
      updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(
    name || existing.name,
    gender !== undefined ? gender : existing.gender,
    age !== undefined ? age : existing.age,
    id_card !== undefined ? id_card : existing.id_card,
    phone !== undefined ? phone : existing.phone,
    village_id !== undefined ? village_id : existing.village_id,
    address !== undefined ? address : existing.address,
    newLivingAlone,
    newAdvancedAge,
    newDisabled,
    newDisabilityLevel,
    chronic_disease !== undefined ? chronic_disease : existing.chronic_disease,
    levelResult.level,
    levelResult.freq,
    notes !== undefined ? notes : existing.notes,
    req.params.id,
  );

  const levelChanged = levelResult.level !== existing.attention_level;
  const freqChanged = levelResult.freq !== existing.required_visit_freq;

  if (levelChanged || freqChanged) {
    rescheduleElderPlans(db, req.params.id, levelResult.freq);
  }

  res.json({
    code: 0,
    message: "更新成功",
    data: {
      attention_level: levelResult.level,
      attention_level_label: levelResult.label,
      required_visit_freq: levelResult.freq,
      level_changed: levelChanged,
      freq_changed: freqChanged,
    },
  });
});

router.delete("/:id", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM elders WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "老人档案不存在" });

  const hasPlans = db
    .prepare("SELECT COUNT(*) as cnt FROM visit_plans WHERE elder_id = ?")
    .get(req.params.id);
  if (hasPlans.cnt > 0) {
    return res
      .status(400)
      .json({ code: 400, message: "该老人存在上门计划记录，无法删除" });
  }

  db.prepare("DELETE FROM elders WHERE id = ?").run(req.params.id);
  res.json({ code: 0, message: "删除成功" });
});

router.get("/:id/errand-account", (req, res) => {
  const elder = db
    .prepare("SELECT * FROM elders WHERE id = ?")
    .get(req.params.id);
  if (!elder)
    return res.status(404).json({ code: 404, message: "老人档案不存在" });

  let account = db
    .prepare("SELECT * FROM errand_accounts WHERE elder_id = ?")
    .get(req.params.id);
  if (!account) {
    db.prepare(
      "INSERT INTO errand_accounts (elder_id, balance, total_paid, total_owed) VALUES (?, 0, 0, 0)",
    ).run(req.params.id);
    account = db
      .prepare("SELECT * FROM errand_accounts WHERE elder_id = ?")
      .get(req.params.id);
  }

  res.json({ code: 0, data: account });
});

router.get("/:id/errand-orders", (req, res) => {
  const elder = db
    .prepare("SELECT * FROM elders WHERE id = ?")
    .get(req.params.id);
  if (!elder)
    return res.status(404).json({ code: 404, message: "老人档案不存在" });

  const { status, date_from, date_to } = req.query;
  let sql = `
    SELECT eo.*,
      s.name as steward_name, s.phone as steward_phone,
      vp.plan_date, vp.time_slot,
      (SELECT COUNT(*) FROM errand_items WHERE errand_order_id = eo.id) as item_count,
      (SELECT COUNT(*) FROM errand_items WHERE errand_order_id = eo.id AND is_fulfilled = 1) as fulfilled_count
    FROM errand_orders eo
    LEFT JOIN stewards s ON eo.steward_id = s.id
    LEFT JOIN visit_plans vp ON eo.plan_id = vp.id
    WHERE eo.elder_id = ?
  `;
  const params = [req.params.id];

  if (status) {
    sql += " AND eo.status = ?";
    params.push(status);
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

  const totalActual = rows
    .filter((r) => r.status === "delivered")
    .reduce((sum, r) => sum + (r.total_actual || 0), 0);
  const totalBudget = rows.reduce((sum, r) => sum + (r.total_budget || 0), 0);

  res.json({
    code: 0,
    data: rows,
    total: rows.length,
    summary: {
      total_orders: rows.length,
      total_budget: totalBudget,
      total_actual_spent: totalActual,
    },
  });
});

router.get("/:id/errand-account-logs", (req, res) => {
  const elder = db
    .prepare("SELECT * FROM elders WHERE id = ?")
    .get(req.params.id);
  if (!elder)
    return res.status(404).json({ code: 404, message: "老人档案不存在" });

  const { log_type, direction } = req.query;
  let sql = `
    SELECT eal.*, eo.total_budget, eo.total_actual, eo.status as order_status
    FROM errand_account_logs eal
    LEFT JOIN errand_orders eo ON eal.errand_order_id = eo.id
    WHERE eal.elder_id = ?
  `;
  const params = [req.params.id];

  if (log_type) {
    sql += " AND eal.log_type = ?";
    params.push(log_type);
  }
  if (direction) {
    sql += " AND eal.direction = ?";
    params.push(direction);
  }

  sql += " ORDER BY eal.created_at DESC";

  const rows = db.prepare(sql).all(...params);
  res.json({ code: 0, data: rows, total: rows.length });
});

router.post("/:id/errand-payment", (req, res) => {
  const { amount, description } = req.body;
  if (!amount || amount <= 0)
    return res.status(400).json({ code: 400, message: "付款金额须大于0" });

  const elder = db
    .prepare("SELECT * FROM elders WHERE id = ?")
    .get(req.params.id);
  if (!elder)
    return res.status(404).json({ code: 404, message: "老人档案不存在" });

  let account = db
    .prepare("SELECT * FROM errand_accounts WHERE elder_id = ?")
    .get(req.params.id);
  if (!account) {
    db.prepare(
      "INSERT INTO errand_accounts (elder_id, balance, total_paid, total_owed) VALUES (?, 0, 0, 0)",
    ).run(req.params.id);
    account = db
      .prepare("SELECT * FROM errand_accounts WHERE elder_id = ?")
      .get(req.params.id);
  }

  const tx = db.transaction(() => {
    db.prepare(
      "UPDATE errand_accounts SET total_paid = total_paid + ?, balance = balance + ?, updated_at = datetime('now', 'localtime') WHERE elder_id = ?",
    ).run(amount, amount, req.params.id);

    db.prepare(
      "INSERT INTO errand_account_logs (elder_id, amount, direction, log_type, description) VALUES (?, ?, 'in', 'payment', ?)",
    ).run(
      req.params.id,
      amount,
      description || `家属代付 ¥${amount.toFixed(2)}`,
    );
  });

  tx();

  const updatedAccount = db
    .prepare("SELECT * FROM errand_accounts WHERE elder_id = ?")
    .get(req.params.id);
  res.json({ code: 0, data: updatedAccount });
});

router.get("/:id/visit-history", (req, res) => {
  const { limit = 20, offset = 0 } = req.query;
  const rows = db
    .prepare(
      `
    SELECT vr.*, vp.plan_date, vp.time_slot, s.name as steward_name, vp.status as plan_status
    FROM visit_records vr
    LEFT JOIN visit_plans vp ON vr.plan_id = vp.id
    LEFT JOIN stewards s ON vr.steward_id = s.id
    WHERE vr.elder_id = ?
    ORDER BY vr.visit_date DESC
    LIMIT ? OFFSET ?
  `,
    )
    .all(req.params.id, limit, offset);

  const total = db
    .prepare("SELECT COUNT(*) as cnt FROM visit_records WHERE elder_id = ?")
    .get(req.params.id).cnt;
  res.json({ code: 0, data: rows, total });
});

module.exports = router;
