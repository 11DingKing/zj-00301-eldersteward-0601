const calculateAttentionLevel = (elder) => {
  const { is_living_alone, is_advanced_age, is_disabled, disability_level } =
    elder;
  let score = 0;
  if (is_living_alone) score += 2;
  if (is_advanced_age) score += 1;
  if (is_disabled) {
    score += 1;
    if (disability_level === "重度") score += 1;
    if (disability_level === "中度") score += 0.5;
  }
  if (score >= 4) return { level: 4, freq: "daily", label: "紧急关注" };
  if (score >= 3) return { level: 3, freq: "semiweekly", label: "特殊关注" };
  if (score >= 2) return { level: 2, freq: "weekly", label: "重点关注" };
  return { level: 1, freq: "biweekly", label: "一般关注" };
};

const determineAbnormal = (record) => {
  const {
    blood_pressure_systolic,
    blood_pressure_diastolic,
    heart_rate,
    body_condition,
  } = record;
  const issues = [];

  if (blood_pressure_systolic && blood_pressure_systolic >= 140) {
    issues.push(`收缩压偏高(${blood_pressure_systolic}mmHg)`);
  }
  if (blood_pressure_systolic && blood_pressure_systolic < 90) {
    issues.push(`收缩压偏低(${blood_pressure_systolic}mmHg)`);
  }
  if (blood_pressure_diastolic && blood_pressure_diastolic >= 90) {
    issues.push(`舒张压偏高(${blood_pressure_diastolic}mmHg)`);
  }
  if (blood_pressure_diastolic && blood_pressure_diastolic < 60) {
    issues.push(`舒张压偏低(${blood_pressure_diastolic}mmHg)`);
  }
  if (heart_rate && (heart_rate > 100 || heart_rate < 60)) {
    issues.push(`心率异常(${heart_rate}次/分)`);
  }
  if (
    body_condition &&
    ["身体不适", "头晕", "胸痛", "胸闷", "呼吸困难", "意识模糊"].some((k) =>
      body_condition.includes(k),
    )
  ) {
    issues.push(`身体状况: ${body_condition}`);
  }

  return {
    has_abnormal: issues.length > 0,
    description: issues.join("；"),
  };
};

const FREQ_DAYS_MAP = {
  daily: [0, 1, 2, 3, 4, 5, 6],
  semiweekly: [0, 2, 4],
  weekly: [2],
  biweekly: [3],
};

const FREQ_SERVICES_MAP = {
  daily: [
    "血压测量,用药提醒,陪聊,助餐",
    "血压测量,清洁卫生,助餐",
    "血压测量,用药提醒,剪指甲,陪聊",
    "血压测量,代购,助餐",
    "血压测量,理发,用药提醒,陪聊",
    "血压测量,清洁卫生,助餐",
    "血压测量,用药提醒,陪聊",
  ],
  semiweekly: [
    "血压测量,理发,剪指甲,陪聊",
    "血压测量,代购,用药提醒",
    "血压测量,清洁卫生,陪聊",
  ],
  weekly: ["血压测量,理发,剪指甲,代购,陪聊"],
  biweekly: ["血压测量,剪指甲,代购,陪聊"],
};

const FREQ_EXPECTED_PER_WEEK = {
  daily: 7,
  semiweekly: 3,
  weekly: 1,
  biweekly: 1,
};

const TIME_SLOTS = [
  "上午 8:00-9:30",
  "上午 9:30-11:00",
  "下午 14:00-15:30",
  "下午 15:30-17:00",
];

const FREQ_LABEL_MAP = {
  daily: "每日",
  semiweekly: "每周3次",
  weekly: "每周1次",
  biweekly: "每2周1次",
};

const rescheduleElderPlans = (db, elderId, newFreq) => {
  const dayjs = require("dayjs");
  const today = dayjs().format("YYYY-MM-DD");

  const futurePlans = db
    .prepare(
      `SELECT * FROM visit_plans WHERE elder_id = ? AND status = 'scheduled' AND plan_date >= ? ORDER BY plan_date ASC`,
    )
    .all(elderId, today);

  if (futurePlans.length === 0) return { cancelled: 0, created: 0 };

  const weeks = [...new Set(futurePlans.map((p) => p.plan_week))];
  const stewardId = futurePlans[0].steward_id;

  const days = FREQ_DAYS_MAP[newFreq] || [2];
  const services = FREQ_SERVICES_MAP[newFreq] || FREQ_SERVICES_MAP.weekly;

  let cancelled = 0;
  let created = 0;

  const tx = db.transaction(() => {
    const cancelResult = db
      .prepare(
        `UPDATE visit_plans SET status = 'cancelled', notes = CASE WHEN notes IS NULL OR notes = '' THEN '关注等级变更，自动取消重排' ELSE notes || ' | 关注等级变更，自动取消重排' END, updated_at = datetime('now', 'localtime') WHERE elder_id = ? AND status = 'scheduled' AND plan_date >= ?`,
      )
      .run(elderId, today);
    cancelled = cancelResult.changes;

    for (const planWeek of weeks) {
      const weekStartStr = planWeek.substring(0, 10);
      const weekStart = dayjs(weekStartStr);

      for (let d = 0; d < days.length; d++) {
        const planDate = weekStart.add(days[d], "day").format("YYYY-MM-DD");

        if (planDate < today) continue;

        const exists = db
          .prepare(
            `SELECT id FROM visit_plans WHERE elder_id = ? AND plan_date = ? AND status != 'cancelled'`,
          )
          .get(elderId, planDate);
        if (exists) continue;

        const timeSlot = TIME_SLOTS[d % TIME_SLOTS.length];
        const svc = services[d % services.length];

        db.prepare(
          `INSERT INTO visit_plans (elder_id, steward_id, plan_date, plan_week, time_slot, status, scheduled_services, notes) VALUES (?, ?, ?, ?, ?, 'scheduled', ?, ?)`,
        ).run(
          elderId,
          stewardId,
          planDate,
          planWeek,
          timeSlot,
          svc,
          `关注等级变更重排，${FREQ_LABEL_MAP[newFreq] || newFreq}`,
        );
        created++;
      }
    }
  });

  tx();
  return { cancelled, created };
};

module.exports = {
  calculateAttentionLevel,
  determineAbnormal,
  FREQ_DAYS_MAP,
  FREQ_SERVICES_MAP,
  FREQ_EXPECTED_PER_WEEK,
  TIME_SLOTS,
  FREQ_LABEL_MAP,
  rescheduleElderPlans,
};
