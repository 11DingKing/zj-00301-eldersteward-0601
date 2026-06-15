const express = require("express");
const router = express.Router();
const db = require("../models/db");
const dayjs = require("dayjs");

const statusTextMap = {
  scheduled: "已排期",
  visited: "已上门",
  abnormal_pending: "有异常待跟进",
  followed_up: "已跟进",
  cancelled: "已取消",
};

const buildPlanDetail = (row) => {
  if (!row) return null;
  return {
    ...row,
    status_text: statusTextMap[row.status] || row.status,
  };
};

router.get("/", (req, res) => {
  const {
    elder_id,
    steward_id,
    village_id,
    status,
    plan_date_from,
    plan_date_to,
    plan_week,
    has_record,
  } = req.query;

  let sql = `
    SELECT vp.*,
      e.name as elder_name, e.gender as elder_gender, e.age as elder_age,
      e.is_living_alone, e.is_advanced_age, e.is_disabled, e.attention_level,
      v.name as village_name, v.is_remote as village_is_remote,
      s.name as steward_name, s.phone as steward_phone,
      al.name as attention_level_name,
      CASE WHEN vr.id IS NOT NULL THEN 1 ELSE 0 END as has_visit_record
    FROM visit_plans vp
    LEFT JOIN elders e ON vp.elder_id = e.id
    LEFT JOIN villages v ON e.village_id = v.id
    LEFT JOIN stewards s ON vp.steward_id = s.id
    LEFT JOIN attention_level_configs al ON e.attention_level = al.level
    LEFT JOIN visit_records vr ON vp.id = vr.plan_id
    WHERE 1=1
  `;
  const params = [];

  if (elder_id) {
    sql += " AND vp.elder_id = ?";
    params.push(elder_id);
  }
  if (steward_id) {
    sql += " AND vp.steward_id = ?";
    params.push(steward_id);
  }
  if (village_id) {
    sql += " AND e.village_id = ?";
    params.push(village_id);
  }
  if (status) {
    sql += " AND vp.status = ?";
    params.push(status);
  }
  if (plan_date_from) {
    sql += " AND vp.plan_date >= ?";
    params.push(plan_date_from);
  }
  if (plan_date_to) {
    sql += " AND vp.plan_date <= ?";
    params.push(plan_date_to);
  }
  if (plan_week) {
    sql += " AND vp.plan_week = ?";
    params.push(plan_week);
  }
  if (has_record === "true") {
    sql += " AND vr.id IS NOT NULL";
  }
  if (has_record === "false") {
    sql += " AND vr.id IS NULL";
  }

  sql += " ORDER BY vp.plan_date ASC, vp.time_slot ASC";

  const rows = db.prepare(sql).all(...params);
  const data = rows.map((r) => buildPlanDetail(r));

  res.json({ code: 0, data, total: data.length });
});

router.get("/weeks", (req, res) => {
  const rows = db
    .prepare(
      `
    SELECT DISTINCT plan_week, MIN(plan_date) as week_start
    FROM visit_plans
    GROUP BY plan_week
    ORDER BY week_start DESC
  `,
    )
    .all();
  res.json({ code: 0, data: rows });
});

router.get("/:id", (req, res) => {
  const row = db
    .prepare(
      `
    SELECT vp.*,
      e.name as elder_name, e.gender as elder_gender, e.age as elder_age,
      e.phone as elder_phone, e.address as elder_address,
      e.is_living_alone, e.is_advanced_age, e.is_disabled, e.disability_level,
      e.chronic_disease, e.notes as elder_notes, e.attention_level,
      v.name as village_name, v.is_remote as village_is_remote, v.distance_km as village_distance,
      s.name as steward_name, s.phone as steward_phone,
      al.name as attention_level_name
    FROM visit_plans vp
    LEFT JOIN elders e ON vp.elder_id = e.id
    LEFT JOIN villages v ON e.village_id = v.id
    LEFT JOIN stewards s ON vp.steward_id = s.id
    LEFT JOIN attention_level_configs al ON e.attention_level = al.level
    WHERE vp.id = ?
  `,
    )
    .get(req.params.id);

  if (!row)
    return res.status(404).json({ code: 404, message: "上门计划不存在" });

  const visitRecord = db
    .prepare("SELECT * FROM visit_records WHERE plan_id = ?")
    .get(req.params.id);
  const followups = visitRecord
    ? db
        .prepare(
          `
    SELECT af.*,
      CASE WHEN af.assigned_to_type = 'steward' THEN s.name ELSE d.name END as assignee_name
    FROM abnormal_followups af
    LEFT JOIN stewards s ON af.assigned_to_type = 'steward' AND af.assigned_to_id = s.id
    LEFT JOIN village_doctors d ON af.assigned_to_type = 'doctor' AND af.assigned_to_id = d.id
    WHERE af.visit_record_id = ?
    ORDER BY af.created_at DESC
  `,
        )
        .all(visitRecord.id)
    : [];

  const data = buildPlanDetail(row);
  data.visit_record = visitRecord || null;
  data.followups = followups;

  res.json({ code: 0, data });
});

router.post("/", (req, res) => {
  const {
    elder_id,
    steward_id,
    plan_date,
    time_slot,
    scheduled_services,
    notes,
  } = req.body;

  if (!elder_id || !steward_id || !plan_date) {
    return res
      .status(400)
      .json({ code: 400, message: "老人、管家和计划日期必填" });
  }

  const elder = db.prepare("SELECT * FROM elders WHERE id = ?").get(elder_id);
  if (!elder) return res.status(404).json({ code: 404, message: "老人不存在" });

  const steward = db
    .prepare("SELECT * FROM stewards WHERE id = ?")
    .get(steward_id);
  if (!steward)
    return res.status(404).json({ code: 404, message: "管家不存在" });

  const dateObj = dayjs(plan_date);
  const weekStart = dateObj.startOf("week");
  const planWeek = `${weekStart.format("YYYY-MM-DD")} 至 ${weekStart.add(6, "day").format("YYYY-MM-DD")}`;

  const result = db
    .prepare(
      `
    INSERT INTO visit_plans (elder_id, steward_id, plan_date, plan_week, time_slot, status, scheduled_services, notes)
    VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?)
  `,
    )
    .run(
      elder_id,
      steward_id,
      plan_date,
      planWeek,
      time_slot || "",
      scheduled_services || "血压测量,陪聊",
      notes || "",
    );

  res.json({ code: 0, data: { id: result.lastInsertRowid } });
});

router.post("/batch-weekly", (req, res) => {
  const {
    week_date,
    stewards_map,
    village_filter,
    elder_ids,
    attention_filter,
  } = req.body;

  if (!week_date) {
    return res.status(400).json({ code: 400, message: "请指定周日期" });
  }

  const weekStart = dayjs(week_date).startOf("week");
  const planWeek = `${weekStart.format("YYYY-MM-DD")} 至 ${weekStart.add(6, "day").format("YYYY-MM-DD")}`;

  let elderSql = "SELECT * FROM elders WHERE 1=1";
  const elderParams = [];
  if (village_filter) {
    elderSql += " AND village_id = ?";
    elderParams.push(village_filter);
  }
  if (elder_ids && elder_ids.length > 0) {
    elderSql += ` AND id IN (${elder_ids.map(() => "?").join(",")})`;
    elderParams.push(...elder_ids);
  }
  if (attention_filter && attention_filter.length > 0) {
    elderSql += ` AND attention_level IN (${attention_filter.map(() => "?").join(",")})`;
    elderParams.push(...attention_filter);
  }

  const elders = db.prepare(elderSql).all(...elderParams);

  const freqDaysMap = {
    daily: [0, 2, 4],
    semiweekly: [0, 2, 4],
    weekly: [2],
    biweekly: [3],
  };
  const freqServicesMap = {
    daily: [
      "血压测量,用药提醒,陪聊",
      "血压测量,清洁卫生,助餐",
      "血压测量,用药提醒,剪指甲,陪聊",
    ],
    semiweekly: [
      "血压测量,理发,剪指甲,陪聊",
      "血压测量,代购,用药提醒",
      "血压测量,清洁卫生,陪聊",
    ],
    weekly: ["血压测量,理发,剪指甲,代购,陪聊"],
    biweekly: ["血压测量,剪指甲,代购,陪聊"],
  };
  const timeSlots = [
    "上午 8:00-9:30",
    "上午 9:30-11:00",
    "下午 14:00-15:30",
    "下午 15:30-17:00",
  ];

  const insertPlan = db.prepare(`
    INSERT INTO visit_plans (elder_id, steward_id, plan_date, plan_week, time_slot, status, scheduled_services, notes)
    VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?)
  `);

  let count = 0;
  const tx = db.transaction(() => {
    for (let i = 0; i < elders.length; i++) {
      const elder = elders[i];
      const stewardId = stewards_map
        ? stewards_map[elder.village_id] || stewards_map["default"]
        : null;
      if (!stewardId) {
        const steward = db
          .prepare("SELECT id FROM stewards WHERE village_id = ? LIMIT 1")
          .get(elder.village_id);
        if (!steward) continue;
      }

      const actualStewardId =
        stewardId ||
        db
          .prepare("SELECT id FROM stewards WHERE village_id = ? LIMIT 1")
          .get(elder.village_id).id;
      const days = freqDaysMap[elder.required_visit_freq] || [2];
      const services =
        freqServicesMap[elder.required_visit_freq] || freqServicesMap.weekly;

      for (let d = 0; d < days.length; d++) {
        const planDate = weekStart.add(days[d], "day").format("YYYY-MM-DD");
        const timeSlot = timeSlots[(i + d) % timeSlots.length];
        const svc = services[d % services.length];

        const exists = db
          .prepare(
            `
          SELECT id FROM visit_plans WHERE elder_id = ? AND plan_date = ?
        `,
          )
          .get(elder.id, planDate);
        if (exists) continue;

        insertPlan.run(
          elder.id,
          actualStewardId,
          planDate,
          planWeek,
          timeSlot,
          svc,
          `按周排期，关注等级${elder.attention_level}级自动排期`,
        );
        count++;
      }
    }
  });

  tx();
  res.json({ code: 0, data: { created_count: count, plan_week: planWeek } });
});

router.put("/:id", (req, res) => {
  const existing = db
    .prepare("SELECT * FROM visit_plans WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "上门计划不存在" });

  const { plan_date, time_slot, steward_id, scheduled_services, notes } =
    req.body;

  db.prepare(
    `
    UPDATE visit_plans SET
      plan_date = COALESCE(?, plan_date),
      time_slot = COALESCE(?, time_slot),
      steward_id = COALESCE(?, steward_id),
      scheduled_services = COALESCE(?, scheduled_services),
      notes = COALESCE(?, notes),
      updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(
    plan_date || null,
    time_slot || null,
    steward_id || null,
    scheduled_services || null,
    notes || null,
    req.params.id,
  );

  res.json({ code: 0, message: "更新成功" });
});

router.post("/:id/cancel", (req, res) => {
  const { reason } = req.body;
  const existing = db
    .prepare("SELECT * FROM visit_plans WHERE id = ?")
    .get(req.params.id);
  if (!existing)
    return res.status(404).json({ code: 404, message: "上门计划不存在" });

  if (
    ["visited", "abnormal_pending", "followed_up"].includes(existing.status)
  ) {
    return res.status(400).json({ code: 400, message: "当前状态无法取消" });
  }

  db.prepare(
    `
    UPDATE visit_plans SET status = 'cancelled', notes = COALESCE(?, notes), updated_at = datetime('now', 'localtime')
    WHERE id = ?
  `,
  ).run(
    reason ? `${existing.notes || ""} | 取消原因: ${reason}` : null,
    req.params.id,
  );

  res.json({ code: 0, message: "已取消" });
});

module.exports = router;
