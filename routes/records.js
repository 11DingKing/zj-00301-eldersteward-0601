const express = require("express");
const router = express.Router();
const db = require("../models/db");
const { determineAbnormal } = require("../middleware/attention");
const dayjs = require("dayjs");

router.get("/", (req, res) => {
  const { elder_id, steward_id, village_id, has_abnormal, date_from, date_to } =
    req.query;

  let sql = `
    SELECT vr.*,
      e.name as elder_name, e.age as elder_age, e.gender as elder_gender,
      v.name as village_name,
      s.name as steward_name,
      vp.plan_date, vp.time_slot, vp.status as plan_status
    FROM visit_records vr
    LEFT JOIN elders e ON vr.elder_id = e.id
    LEFT JOIN villages v ON e.village_id = v.id
    LEFT JOIN stewards s ON vr.steward_id = s.id
    LEFT JOIN visit_plans vp ON vr.plan_id = vp.id
    WHERE 1=1
  `;
  const params = [];

  if (elder_id) {
    sql += " AND vr.elder_id = ?";
    params.push(elder_id);
  }
  if (steward_id) {
    sql += " AND vr.steward_id = ?";
    params.push(steward_id);
  }
  if (village_id) {
    sql += " AND e.village_id = ?";
    params.push(village_id);
  }
  if (has_abnormal !== undefined) {
    sql += " AND vr.has_abnormal = ?";
    params.push(has_abnormal === "true" || has_abnormal === "1" ? 1 : 0);
  }
  if (date_from) {
    sql += " AND DATE(vr.visit_date) >= ?";
    params.push(date_from);
  }
  if (date_to) {
    sql += " AND DATE(vr.visit_date) <= ?";
    params.push(date_to);
  }

  sql += " ORDER BY vr.visit_date DESC";

  const rows = db.prepare(sql).all(...params);
  res.json({ code: 0, data: rows, total: rows.length });
});

router.get("/:id", (req, res) => {
  const row = db
    .prepare(
      `
    SELECT vr.*,
      e.name as elder_name, e.age as elder_age, e.gender as elder_gender,
      e.phone as elder_phone, e.address as elder_address,
      e.is_living_alone, e.is_advanced_age, e.attention_level, e.chronic_disease,
      v.name as village_name,
      s.name as steward_name, s.phone as steward_phone,
      vp.plan_date, vp.time_slot, vp.status as plan_status, vp.scheduled_services
    FROM visit_records vr
    LEFT JOIN elders e ON vr.elder_id = e.id
    LEFT JOIN villages v ON e.village_id = v.id
    LEFT JOIN stewards s ON vr.steward_id = s.id
    LEFT JOIN visit_plans vp ON vr.plan_id = vp.id
    WHERE vr.id = ?
  `,
    )
    .get(req.params.id);

  if (!row)
    return res.status(404).json({ code: 404, message: "服务记录不存在" });

  const followups = db
    .prepare(
      `
    SELECT af.*,
      CASE WHEN af.assigned_to_type = 'steward' THEN s.name ELSE d.name END as assignee_name,
      CASE WHEN af.assigned_to_type = 'steward' THEN s.phone ELSE d.phone END as assignee_phone
    FROM abnormal_followups af
    LEFT JOIN stewards s ON af.assigned_to_type = 'steward' AND af.assigned_to_id = s.id
    LEFT JOIN village_doctors d ON af.assigned_to_type = 'doctor' AND af.assigned_to_id = d.id
    WHERE af.visit_record_id = ?
    ORDER BY af.created_at DESC
  `,
    )
    .all(row.id);

  const errandOrders = db
    .prepare(
      `
    SELECT eo.*, 
      (SELECT COUNT(*) FROM errand_items WHERE errand_order_id = eo.id) as item_count,
      (SELECT COUNT(*) FROM errand_items WHERE errand_order_id = eo.id AND is_fulfilled = 1) as fulfilled_count
    FROM errand_orders eo
    WHERE eo.visit_record_id = ?
    ORDER BY eo.created_at DESC
  `,
    )
    .all(row.id);

  res.json({
    code: 0,
    data: { ...row, followups, errand_orders: errandOrders },
  });
});

router.post("/", (req, res) => {
  const {
    plan_id,
    elder_id,
    steward_id,
    visit_date,
    blood_pressure_systolic,
    blood_pressure_diastolic,
    heart_rate,
    body_condition,
    abnormal_manual,
    abnormal_description_manual,
    services_performed,
    purchase_items,
    notes,
  } = req.body;

  if (!plan_id || !elder_id || !steward_id) {
    return res
      .status(400)
      .json({ code: 400, message: "计划ID、老人ID、管家ID必填" });
  }

  const plan = db
    .prepare("SELECT * FROM visit_plans WHERE id = ?")
    .get(plan_id);
  if (!plan)
    return res.status(404).json({ code: 404, message: "上门计划不存在" });
  if (plan.status === "cancelled")
    return res.status(400).json({ code: 400, message: "该计划已取消" });

  const existingRecord = db
    .prepare("SELECT id FROM visit_records WHERE plan_id = ?")
    .get(plan_id);
  if (existingRecord) {
    return res
      .status(400)
      .json({ code: 400, message: "该计划已有服务记录，请使用更新接口" });
  }

  const abnormalAuto = determineAbnormal({
    blood_pressure_systolic,
    blood_pressure_diastolic,
    heart_rate,
    body_condition,
  });

  const has_abnormal =
    abnormal_manual === true
      ? 1
      : abnormal_manual === false
        ? 0
        : abnormalAuto.has_abnormal
          ? 1
          : 0;
  const finalAbnormalDesc =
    abnormal_description_manual || abnormalAuto.description || "";

  const tx = db.transaction(() => {
    const result = db
      .prepare(
        `
      INSERT INTO visit_records (plan_id, elder_id, steward_id, visit_date,
        blood_pressure_systolic, blood_pressure_diastolic, heart_rate,
        body_condition, has_abnormal, abnormal_description,
        services_performed, purchase_items, notes)
      VALUES (?, ?, ?, COALESCE(?, datetime('now', 'localtime')),
        ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `,
      )
      .run(
        plan_id,
        elder_id,
        steward_id,
        visit_date || null,
        blood_pressure_systolic || null,
        blood_pressure_diastolic || null,
        heart_rate || null,
        body_condition || "",
        has_abnormal,
        finalAbnormalDesc,
        services_performed || "",
        purchase_items || "",
        notes || "",
      );

    const newPlanStatus = has_abnormal ? "abnormal_pending" : "visited";
    db.prepare(
      `UPDATE visit_plans SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
    ).run(newPlanStatus, plan_id);

    let followupId = null;
    let followupPriority = "normal";
    let followupEscalationNote = null;

    if (has_abnormal) {
      const elder = db
        .prepare(
          "SELECT e.village_id, e.attention_level, v.district, v.is_remote FROM elders e LEFT JOIN villages v ON e.village_id = v.id WHERE e.id = ?",
        )
        .get(elder_id);
      let assigned_to_type = "steward";
      let assigned_to_id = steward_id;
      let priority = "normal";
      let escalationNote = null;
      let escalatedFromVillageId = null;

      const isUrgentCondition =
        elder.attention_level >= 3 ||
        (blood_pressure_systolic && blood_pressure_systolic >= 180) ||
        (body_condition &&
          ["胸痛", "胸闷", "呼吸困难", "意识模糊"].some((k) =>
            body_condition.includes(k),
          ));

      if (isUrgentCondition) {
        priority = "urgent";

        const doctor = db
          .prepare(
            "SELECT id FROM village_doctors WHERE village_id = ? LIMIT 1",
          )
          .get(elder.village_id);

        if (doctor) {
          assigned_to_type = "doctor";
          assigned_to_id = doctor.id;
        } else {
          escalatedFromVillageId = elder.village_id;

          const nearbyDoctor = db
            .prepare(
              `SELECT vd.id, vd.village_id FROM village_doctors vd
               LEFT JOIN villages v ON vd.village_id = v.id
               WHERE v.district = ? AND vd.village_id != ?
               ORDER BY v.distance_km ASC LIMIT 1`,
            )
            .get(elder.district, elder.village_id);

          if (nearbyDoctor) {
            assigned_to_type = "doctor";
            assigned_to_id = nearbyDoctor.id;
            escalationNote = "本村无村医，已转派至同乡邻近村医紧急处理";
          } else {
            const anyDoctor = db
              .prepare("SELECT id FROM village_doctors LIMIT 1")
              .get();
            if (anyDoctor) {
              assigned_to_type = "doctor";
              assigned_to_id = anyDoctor.id;
              escalationNote = "本村及同乡无村医，已转派至其他乡村医紧急处理";
            } else {
              escalationNote =
                "本村无村医且无可转派村医，紧急指派管家先行处理，请立即联系上级医疗机构";
            }
          }
        }
      }

      const dueDate = dayjs()
        .add(priority === "urgent" ? (escalationNote ? 0 : 1) : 2, "day")
        .format("YYYY-MM-DD");

      const followupResult = db
        .prepare(
          `
        INSERT INTO abnormal_followups (visit_record_id, elder_id, abnormal_type, description,
          assigned_to_type, assigned_to_id, priority, status, due_date, escalation_note, escalated_from_village_id)
        VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)
      `,
        )
        .run(
          result.lastInsertRowid,
          elder_id,
          blood_pressure_systolic && blood_pressure_systolic >= 140
            ? "血压异常"
            : "健康异常",
          finalAbnormalDesc,
          assigned_to_type,
          assigned_to_id,
          priority,
          dueDate,
          escalationNote,
          escalatedFromVillageId,
        );
      followupId = followupResult.lastInsertRowid;
      followupPriority = priority;
      followupEscalationNote = escalationNote;
    }

    return {
      recordId: result.lastInsertRowid,
      followupId,
      planStatus: newPlanStatus,
      escalationNote: followupEscalationNote,
      priority: followupPriority,
    };
  });

  const result = tx();

  res.json({
    code: 0,
    data: {
      record_id: result.recordId,
      plan_status: result.planStatus,
      has_abnormal: has_abnormal === 1,
      abnormal_description: finalAbnormalDesc,
      followup_id: result.followupId,
      escalation_note: result.escalationNote,
      priority: result.priority,
    },
  });
});

router.put("/:id", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM visit_records WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "服务记录不存在" });

  const {
    blood_pressure_systolic,
    blood_pressure_diastolic,
    heart_rate,
    body_condition,
    abnormal_manual,
    abnormal_description_manual,
    services_performed,
    purchase_items,
    notes,
  } = req.body;

  const abnormalAuto = determineAbnormal({
    blood_pressure_systolic:
      blood_pressure_systolic !== undefined
        ? blood_pressure_systolic
        : existing.blood_pressure_systolic,
    blood_pressure_diastolic:
      blood_pressure_diastolic !== undefined
        ? blood_pressure_diastolic
        : existing.blood_pressure_diastolic,
    heart_rate: heart_rate !== undefined ? heart_rate : existing.heart_rate,
    body_condition:
      body_condition !== undefined ? body_condition : existing.body_condition,
  });

  const oldAbnormal = existing.has_abnormal;
  let has_abnormal;
  if (abnormal_manual !== undefined) {
    has_abnormal = abnormal_manual ? 1 : 0;
  } else if (
    abnormal_manual === undefined &&
    (blood_pressure_systolic !== undefined ||
      blood_pressure_diastolic !== undefined ||
      heart_rate !== undefined ||
      body_condition !== undefined)
  ) {
    has_abnormal = abnormalAuto.has_abnormal ? 1 : 0;
  } else {
    has_abnormal = oldAbnormal;
  }

  const finalSystolic =
    blood_pressure_systolic !== undefined
      ? blood_pressure_systolic
      : existing.blood_pressure_systolic;
  const finalDiastolic =
    blood_pressure_diastolic !== undefined
      ? blood_pressure_diastolic
      : existing.blood_pressure_diastolic;
  const finalHeartRate =
    heart_rate !== undefined ? heart_rate : existing.heart_rate;
  const finalBody =
    body_condition !== undefined ? body_condition : existing.body_condition;
  const finalAbnormalDesc =
    abnormal_description_manual !== undefined
      ? abnormal_description_manual
      : abnormalAuto.has_abnormal
        ? abnormalAuto.description
        : existing.abnormal_description;

  const tx = db.transaction(() => {
    db.prepare(
      `
      UPDATE visit_records SET
        blood_pressure_systolic = ?, blood_pressure_diastolic = ?, heart_rate = ?,
        body_condition = ?, has_abnormal = ?, abnormal_description = ?,
        services_performed = COALESCE(?, services_performed),
        purchase_items = COALESCE(?, purchase_items),
        notes = COALESCE(?, notes)
      WHERE id = ?
    `,
    ).run(
      finalSystolic,
      finalDiastolic,
      finalHeartRate,
      finalBody,
      has_abnormal,
      finalAbnormalDesc,
      services_performed || null,
      purchase_items || null,
      notes || null,
      req.params.id,
    );

    if (has_abnormal !== oldAbnormal) {
      const newPlanStatus = has_abnormal ? "abnormal_pending" : "visited";
      db.prepare(
        `UPDATE visit_plans SET status = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`,
      ).run(newPlanStatus, existing.plan_id);
    }
  });

  tx();

  res.json({
    code: 0,
    message: "更新成功",
    data: {
      has_abnormal: has_abnormal === 1,
      abnormal_changed: has_abnormal !== oldAbnormal,
    },
  });
});

module.exports = router;
