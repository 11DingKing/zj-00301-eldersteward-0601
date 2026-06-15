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
    ["身体不适", "头晕", "胸痛", "呼吸困难", "意识模糊"].some((k) =>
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

module.exports = { calculateAttentionLevel, determineAbnormal };
