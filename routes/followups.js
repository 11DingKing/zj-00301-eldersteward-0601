const express = require("express");
const router = express.Router();
const db = require("../models/db");
const dayjs = require("dayjs");

const statusTextMap = {
  pending: "待处理",
  in_progress: "处理中",
  resolved: "已解决",
  closed: "已关闭",
};

const priorityTextMap = {
  urgent: "紧急",
  normal: "普通",
  low: "低",
};

const buildFollowupDetail = (row) => {
  if (!row) return null;
  return {
    ...row,
    status_text: statusTextMap[row.status] || row.status,
    priority_text: priorityTextMap[row.priority] || row.priority,
    assigned_to_type_text:
      row.assigned_to_type === "steward" ? "养老管家" : "村医",
  };
};

router.get("/", (req, res) => {
  const {
    elder_id,
    status,
    priority,
    assigned_to_type,
    assigned_to_id,
    village_id,
    overdue,
  } = req.query;

  let sql = `
    SELECT af.*,
      e.name as elder_name, e.age as elder_age, e.phone as elder_phone,
      e.address as elder_address, e.is_living_alone, e.attention_level,
      v.name as village_name,
      CASE WHEN af.assigned_to_type = 'steward' THEN s.name ELSE d.name END as assignee_name,
      CASE WHEN af.assigned_to_type = 'steward' THEN s.phone ELSE d.phone END as assignee_phone,
      vr.visit_date, vr.blood_pressure_systolic, vr.blood_pressure_diastolic, vr.body_condition
    FROM abnormal_followups af
    LEFT JOIN elders e ON af.elder_id = e.id
    LEFT JOIN villages v ON e.village_id = v.id
    LEFT JOIN stewards s ON af.assigned_to_type = 'steward' AND af.assigned_to_id = s.id
    LEFT JOIN village_doctors d ON af.assigned_to_type = 'doctor' AND af.assigned_to_id = d.id
    LEFT JOIN visit_records vr ON af.visit_record_id = vr.id
    WHERE 1=1
  `;
  const params = [];

  if (elder_id) {
    sql += " AND af.elder_id = ?";
    params.push(elder_id);
  }
  if (status) {
    sql += " AND af.status = ?";
    params.push(status);
  }
  if (priority) {
    sql += " AND af.priority = ?";
    params.push(priority);
  }
  if (assigned_to_type) {
    sql += " AND af.assigned_to_type = ?";
    params.push(assigned_to_type);
  }
  if (assigned_to_id) {
    sql += " AND af.assigned_to_id = ?";
    params.push(assigned_to_id);
  }
  if (village_id) {
    sql += " AND e.village_id = ?";
    params.push(village_id);
  }
  if (overdue === "true") {
    sql +=
      " AND af.due_date < date('now', 'localtime') AND af.status IN ('pending', 'in_progress')";
  }

  sql +=
    ' ORDER BY CASE af.priority WHEN "urgent" THEN 1 WHEN "normal" THEN 2 ELSE 3 END, af.created_at DESC';

  const rows = db.prepare(sql).all(...params);
  const data = rows.map((r) => buildFollowupDetail(r));
  res.json({ code: 0, data, total: data.length });
});

router.get("/stats", (req, res) => {
  const total = db
    .prepare("SELECT COUNT(*) as cnt FROM abnormal_followups")
    .get().cnt;
  const pending = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM abnormal_followups WHERE status = 'pending'",
    )
    .get().cnt;
  const inProgress = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM abnormal_followups WHERE status = 'in_progress'",
    )
    .get().cnt;
  const resolved = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM abnormal_followups WHERE status = 'resolved'",
    )
    .get().cnt;
  const urgent = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM abnormal_followups WHERE priority = 'urgent' AND status IN ('pending', 'in_progress')",
    )
    .get().cnt;
  const overdue = db
    .prepare(
      `
    SELECT COUNT(*) as cnt FROM abnormal_followups
    WHERE due_date < date('now', 'localtime') AND status IN ('pending', 'in_progress')
  `,
    )
    .get().cnt;

  res.json({
    code: 0,
    data: {
      total,
      pending,
      in_progress: inProgress,
      resolved,
      urgent_pending: urgent,
      overdue,
      resolved_rate: total > 0 ? Math.round((resolved / total) * 1000) / 10 : 0,
    },
  });
});

router.get("/:id", (req, res) => {
  const row = db
    .prepare(
      `
    SELECT af.*,
      e.name as elder_name, e.age as elder_age, e.gender as elder_gender,
      e.phone as elder_phone, e.address as elder_address,
      e.is_living_alone, e.is_advanced_age, e.is_disabled, e.chronic_disease,
      v.name as village_name, v.is_remote as village_is_remote,
      CASE WHEN af.assigned_to_type = 'steward' THEN s.name ELSE d.name END as assignee_name,
      CASE WHEN af.assigned_to_type = 'steward' THEN s.phone ELSE d.phone END as assignee_phone,
      CASE WHEN af.assigned_to_type = 'steward' THEN s.service_scope ELSE d.clinic END as assignee_info,
      vr.visit_date, vr.blood_pressure_systolic, vr.blood_pressure_diastolic,
      vr.heart_rate, vr.body_condition, vr.services_performed, vr.notes as record_notes
    FROM abnormal_followups af
    LEFT JOIN elders e ON af.elder_id = e.id
    LEFT JOIN villages v ON e.village_id = v.id
    LEFT JOIN stewards s ON af.assigned_to_type = 'steward' AND af.assigned_to_id = s.id
    LEFT JOIN village_doctors d ON af.assigned_to_type = 'doctor' AND af.assigned_to_id = d.id
    LEFT JOIN visit_records vr ON af.visit_record_id = vr.id
    WHERE af.id = ?
  `,
    )
    .get(req.params.id);

  if (!row)
    return res.status(404).json({ code: 404, message: "跟进记录不存在" });

  const data = buildFollowupDetail(row);
  res.json({ code: 0, data });
});

router.post("/", (req, res) => {
  const {
    visit_record_id,
    elder_id,
    abnormal_type,
    description,
    assigned_to_type,
    assigned_to_id,
    priority,
    due_date,
  } = req.body;

  if (!visit_record_id || !elder_id) {
    return res
      .status(400)
      .json({ code: 400, message: "服务记录ID和老人ID必填" });
  }

  const record = db
    .prepare("SELECT * FROM visit_records WHERE id = ?")
    .get(visit_record_id);
  if (!record)
    return res.status(404).json({ code: 404, message: "服务记录不存在" });

  let actualAssigneeType = assigned_to_type || "steward";
  let actualAssigneeId = assigned_to_id;

  if (!actualAssigneeId) {
    if (actualAssigneeType === "steward") {
      const steward = db
        .prepare(
          `
        SELECT s.id FROM stewards s
        LEFT JOIN elders e ON s.village_id = e.village_id
        WHERE e.id = ? LIMIT 1
      `,
        )
        .get(elder_id);
      if (steward) actualAssigneeId = steward.id;
    } else {
      const doctor = db
        .prepare(
          `
        SELECT d.id FROM village_doctors d
        LEFT JOIN elders e ON d.village_id = e.village_id
        WHERE e.id = ? LIMIT 1
      `,
        )
        .get(elder_id);
      if (doctor) actualAssigneeId = doctor.id;
    }
  }

  const actualPriority = priority || "normal";
  const actualDueDate =
    due_date ||
    dayjs()
      .add(actualPriority === "urgent" ? 1 : 2, "day")
      .format("YYYY-MM-DD");

  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `
      INSERT INTO abnormal_followups (visit_record_id, elder_id, abnormal_type, description,
        assigned_to_type, assigned_to_id, priority, status, due_date)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?)
    `,
      )
      .run(
        visit_record_id,
        elder_id,
        abnormal_type || "健康异常",
        description || "",
        actualAssigneeType,
        actualAssigneeId,
        actualPriority,
        actualDueDate,
      );

    db.prepare(`UPDATE visit_records SET has_abnormal = 1 WHERE id = ?`).run(
      visit_record_id,
    );
    const planId = record.plan_id;
    if (planId) {
      db.prepare(
        `UPDATE visit_plans SET status = 'abnormal_pending', updated_at = datetime('now', 'localtime') WHERE id = ?`,
      ).run(planId);
    }

    return result.lastInsertRowid;
  });

  const id = tx();
  res.json({ code: 0, data: { id } });
});

router.put("/:id/assign", (req, res) => {
  const { assigned_to_type, assigned_to_id } = req.body;
  if (!assigned_to_type || !assigned_to_id) {
    return res.status(400).json({ code: 400, message: "指派类型和人员ID必填" });
  }

  const existing = db
    .prepare("SELECT * FROM abnormal_followups WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "跟进记录不存在" });

  db.prepare(
    `
    UPDATE abnormal_followups SET
      assigned_to_type = ?, assigned_to_id = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(assigned_to_type, assigned_to_id, req.params.id);

  res.json({ code: 0, message: "指派成功" });
});

router.put("/:id/start", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM abnormal_followups WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "跟进记录不存在" });

  if (existing.status !== "pending") {
    return res
      .status(400)
      .json({ code: 400, message: "仅待处理状态可开始处理" });
  }

  db.prepare(
    `
    UPDATE abnormal_followups SET status = 'in_progress', updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(req.params.id);

  res.json({ code: 0, message: "已开始处理" });
});

router.put("/:id/resolve", (req, res) => {
  const { follow_up_result } = req.body;
  if (!follow_up_result) {
    return res.status(400).json({ code: 400, message: "请填写处理结果" });
  }

  const existing = db
    .prepare("SELECT * FROM abnormal_followups WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "跟进记录不存在" });

  if (!["pending", "in_progress"].includes(existing.status)) {
    return res.status(400).json({ code: 400, message: "当前状态不可结案" });
  }

  const tx = db.transaction(() => {
    db.prepare(
      `
      UPDATE abnormal_followups SET
        status = 'resolved', follow_up_result = ?, follow_up_date = datetime('now', 'localtime'),
        updated_at = datetime('now', 'localtime')
      WHERE id = ?
    `,
    ).run(follow_up_result, req.params.id);

    const remaining = db
      .prepare(
        `
      SELECT COUNT(*) as cnt FROM abnormal_followups
      WHERE visit_record_id = ? AND status IN ('pending', 'in_progress')
    `,
      )
      .get(existing.visit_record_id);

    if (remaining.cnt === 0 && existing.visit_record_id) {
      const record = db
        .prepare("SELECT plan_id FROM visit_records WHERE id = ?")
        .get(existing.visit_record_id);
      if (record && record.plan_id) {
        db.prepare(
          `UPDATE visit_plans SET status = 'followed_up', updated_at = datetime('now', 'localtime') WHERE id = ?`,
        ).run(record.plan_id);
      }
    }
  });

  tx();
  res.json({ code: 0, message: "已结案" });
});

router.put("/:id/close", (req, res) => {
  const { reason } = req.body;
  const existing = db
    .prepare("SELECT * FROM abnormal_followups WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "跟进记录不存在" });

  db.prepare(
    `
    UPDATE abnormal_followups SET
      status = 'closed', follow_up_result = ?, updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(reason || "手动关闭", req.params.id);

  res.json({ code: 0, message: "已关闭" });
});

module.exports = router;
