const express = require("express");
const router = express.Router();
const db = require("../models/db");
const dayjs = require("dayjs");
const { FREQ_EXPECTED_PER_WEEK } = require("../middleware/attention");

router.get("/overview", (req, res) => {
  const { start_date, end_date } = req.query;

  const now = dayjs();
  const defaultStart = now.subtract(30, "day").format("YYYY-MM-DD");
  const defaultEnd = now.format("YYYY-MM-DD");
  const s = start_date || defaultStart;
  const e = end_date || defaultEnd;

  const totalElders = db
    .prepare("SELECT COUNT(*) as cnt FROM elders")
    .get().cnt;
  const aloneElders = db
    .prepare("SELECT COUNT(*) as cnt FROM elders WHERE is_living_alone = 1")
    .get().cnt;
  const disabledElders = db
    .prepare("SELECT COUNT(*) as cnt FROM elders WHERE is_disabled = 1")
    .get().cnt;
  const advancedElders = db
    .prepare("SELECT COUNT(*) as cnt FROM elders WHERE is_advanced_age = 1")
    .get().cnt;

  const totalPlans = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM visit_plans WHERE plan_date BETWEEN ? AND ?",
    )
    .get(s, e).cnt;
  const visitedPlans = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM visit_plans WHERE plan_date BETWEEN ? AND ? AND status IN ('visited', 'abnormal_pending', 'followed_up')`,
    )
    .get(s, e).cnt;
  const cancelledPlans = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM visit_plans WHERE plan_date BETWEEN ? AND ? AND status = 'cancelled'`,
    )
    .get(s, e).cnt;

  const totalRecords = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM visit_records WHERE DATE(visit_date) BETWEEN ? AND ?`,
    )
    .get(s, e).cnt;
  const abnormalRecords = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM visit_records WHERE DATE(visit_date) BETWEEN ? AND ? AND has_abnormal = 1`,
    )
    .get(s, e).cnt;

  const totalFollowups = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM abnormal_followups WHERE DATE(created_at) BETWEEN ? AND ?",
    )
    .get(s, e).cnt;
  const resolvedFollowups = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM abnormal_followups WHERE DATE(created_at) BETWEEN ? AND ? AND status IN ('resolved', 'closed')`,
    )
    .get(s, e).cnt;
  const pendingFollowups = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM abnormal_followups WHERE status IN ('pending', 'in_progress')",
    )
    .get().cnt;

  const errandTotal = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM errand_orders WHERE DATE(created_at) BETWEEN ? AND ?",
    )
    .get(s, e).cnt;
  const errandDelivered = db
    .prepare(
      "SELECT COUNT(*) as cnt FROM errand_orders WHERE DATE(created_at) BETWEEN ? AND ? AND status = 'delivered'",
    )
    .get(s, e).cnt;
  const errandTotalActual = db
    .prepare(
      "SELECT COALESCE(SUM(total_actual), 0) as total FROM errand_orders WHERE DATE(created_at) BETWEEN ? AND ? AND status = 'delivered'",
    )
    .get(s, e).total;
  const errandTotalBudget = db
    .prepare(
      "SELECT COALESCE(SUM(total_budget), 0) as total FROM errand_orders WHERE DATE(created_at) BETWEEN ? AND ?",
    )
    .get(s, e).total;

  const levelBreakdown = db
    .prepare(
      `
    SELECT al.level, al.name, COUNT(e.id) as count
    FROM attention_level_configs al LEFT JOIN elders e ON al.level = e.attention_level
    GROUP BY al.level ORDER BY al.level
  `,
    )
    .all();

  res.json({
    code: 0,
    data: {
      period: { start_date: s, end_date: e },
      elders: {
        total: totalElders,
        living_alone: aloneElders,
        disabled: disabledElders,
        advanced_age: advancedElders,
        level_breakdown: levelBreakdown,
      },
      visits: {
        total_plans: totalPlans,
        visited_plans: visitedPlans,
        cancelled_plans: cancelledPlans,
        visit_rate:
          totalPlans > 0
            ? Math.round((visitedPlans / totalPlans) * 1000) / 10
            : 0,
        total_records: totalRecords,
        abnormal_records: abnormalRecords,
        abnormal_rate:
          totalRecords > 0
            ? Math.round((abnormalRecords / totalRecords) * 1000) / 10
            : 0,
      },
      followups: {
        total: totalFollowups,
        resolved: resolvedFollowups,
        pending: pendingFollowups,
        resolution_rate:
          totalFollowups > 0
            ? Math.round((resolvedFollowups / totalFollowups) * 1000) / 10
            : 0,
      },
      errands: {
        total_orders: errandTotal,
        delivered_orders: errandDelivered,
        delivery_rate:
          errandTotal > 0
            ? Math.round((errandDelivered / errandTotal) * 1000) / 10
            : 0,
        total_budget: errandTotalBudget,
        total_actual: errandTotalActual,
        avg_order_amount:
          errandDelivered > 0
            ? Math.round((errandTotalActual / errandDelivered) * 100) / 100
            : 0,
      },
    },
  });
});

router.get("/villages", (req, res) => {
  const { start_date, end_date } = req.query;

  const now = dayjs();
  const defaultStart = now.subtract(30, "day").format("YYYY-MM-DD");
  const defaultEnd = now.format("YYYY-MM-DD");
  const s = start_date || defaultStart;
  const e = end_date || defaultEnd;

  const rows = db
    .prepare(
      `
    SELECT
      v.id, v.name, v.is_remote, v.distance_km,
      (SELECT COUNT(*) FROM elders WHERE village_id = v.id) as total_elders,
      (SELECT COUNT(*) FROM elders WHERE village_id = v.id AND is_living_alone = 1) as alone_elders,
      (SELECT COUNT(*) FROM elders WHERE village_id = v.id AND is_disabled = 1) as disabled_elders,
      COUNT(DISTINCT CASE WHEN vp.id IS NOT NULL AND vp.plan_date BETWEEN ? AND ? AND vp.status != 'cancelled' THEN e.id END) as covered_elders,
      COUNT(DISTINCT CASE WHEN vp.id IS NOT NULL AND vp.plan_date BETWEEN ? AND ? AND vp.status IN ('visited', 'abnormal_pending', 'followed_up') THEN e.id END) as visited_elders,
      COUNT(DISTINCT CASE WHEN vp.id IS NOT NULL AND vp.plan_date BETWEEN ? AND ? THEN vp.id END) as total_plans,
      COUNT(DISTINCT CASE WHEN vp.id IS NOT NULL AND vp.plan_date BETWEEN ? AND ? AND vp.status IN ('visited', 'abnormal_pending', 'followed_up') THEN vp.id END) as completed_plans,
      COUNT(DISTINCT CASE WHEN vp.id IS NOT NULL AND vp.plan_date BETWEEN ? AND ? AND vp.status = 'cancelled' THEN vp.id END) as cancelled_plans,
      COUNT(DISTINCT CASE WHEN vr.id IS NOT NULL AND DATE(vr.visit_date) BETWEEN ? AND ? THEN vr.id END) as visit_records,
      COUNT(DISTINCT CASE WHEN vr.id IS NOT NULL AND DATE(vr.visit_date) BETWEEN ? AND ? AND vr.has_abnormal = 1 THEN vr.id END) as abnormal_count,
      COUNT(DISTINCT CASE WHEN af.id IS NOT NULL AND DATE(af.created_at) BETWEEN ? AND ? THEN af.id END) as total_followups,
      COUNT(DISTINCT CASE WHEN af.id IS NOT NULL AND DATE(af.created_at) BETWEEN ? AND ? AND af.status IN ('resolved', 'closed') THEN af.id END) as resolved_followups
    FROM villages v
    LEFT JOIN elders e ON v.id = e.village_id
    LEFT JOIN visit_plans vp ON e.id = vp.elder_id
    LEFT JOIN visit_records vr ON vp.id = vr.plan_id
    LEFT JOIN abnormal_followups af ON vr.id = af.visit_record_id
    GROUP BY v.id ORDER BY v.id
  `,
    )
    .all(s, e, s, e, s, e, s, e, s, e, s, e, s, e, s, e, s, e);

  const data = rows.map((r) => ({
    id: r.id,
    name: r.name,
    is_remote: r.is_remote === 1,
    distance_km: r.distance_km,
    total_elders: r.total_elders || 0,
    alone_elders: r.alone_elders || 0,
    disabled_elders: r.disabled_elders || 0,
    covered_elders: r.covered_elders || 0,
    visited_elders: r.visited_elders || 0,
    coverage_rate:
      r.total_elders > 0
        ? Math.round(((r.covered_elders || 0) / r.total_elders) * 1000) / 10
        : 0,
    visit_coverage_rate:
      r.total_elders > 0
        ? Math.round(((r.visited_elders || 0) / r.total_elders) * 1000) / 10
        : 0,
    alone_visit_freq:
      r.alone_elders > 0
        ? Math.round(((r.completed_plans || 0) / r.alone_elders) * 10) / 10
        : 0,
    total_plans: r.total_plans || 0,
    completed_plans: r.completed_plans || 0,
    cancelled_plans: r.cancelled_plans || 0,
    completion_rate:
      r.total_plans > 0
        ? Math.round(((r.completed_plans || 0) / r.total_plans) * 1000) / 10
        : 0,
    visit_records: r.visit_records || 0,
    abnormal_count: r.abnormal_count || 0,
    abnormal_rate:
      r.visit_records > 0
        ? Math.round(((r.abnormal_count || 0) / r.visit_records) * 1000) / 10
        : 0,
    total_followups: r.total_followups || 0,
    resolved_followups: r.resolved_followups || 0,
    followup_resolution_rate:
      r.total_followups > 0
        ? Math.round(((r.resolved_followups || 0) / r.total_followups) * 1000) /
          10
        : 0,
  }));

  const thisWeekStart = dayjs().startOf("week").format("YYYY-MM-DD");
  const thisWeekEnd = dayjs().endOf("week").format("YYYY-MM-DD");

  for (const village of data) {
    const eldersWithPlans = db
      .prepare(
        `
      SELECT e.id, e.name, e.attention_level, e.required_visit_freq,
        al.name as attention_level_name,
        COUNT(CASE WHEN vp.status != 'cancelled' AND vp.plan_date BETWEEN ? AND ? THEN 1 END) as current_week_plans
      FROM elders e
      LEFT JOIN attention_level_configs al ON e.attention_level = al.level
      LEFT JOIN visit_plans vp ON e.id = vp.elder_id
      WHERE e.village_id = ?
      GROUP BY e.id
    `,
      )
      .all(thisWeekStart, thisWeekEnd, village.id);

    village.freq_mismatch_elders = eldersWithPlans
      .filter(
        (el) =>
          el.attention_level >= 2 &&
          el.current_week_plans <
            (FREQ_EXPECTED_PER_WEEK[el.required_visit_freq] || 1),
      )
      .map((el) => ({
        id: el.id,
        name: el.name,
        attention_level: el.attention_level,
        attention_level_name: el.attention_level_name,
        required_visit_freq: el.required_visit_freq,
        expected_plans_per_week:
          FREQ_EXPECTED_PER_WEEK[el.required_visit_freq] || 1,
        current_week_plans: el.current_week_plans,
      }));

    village.freq_mismatch_count = village.freq_mismatch_elders.length;

    const highAttentionElders = eldersWithPlans.filter(
      (el) => el.attention_level >= 2,
    );
    const adequateCount = highAttentionElders.filter(
      (el) =>
        el.current_week_plans >=
        (FREQ_EXPECTED_PER_WEEK[el.required_visit_freq] || 1),
    ).length;
    village.freq_adequacy_rate =
      highAttentionElders.length > 0
        ? Math.round((adequateCount / highAttentionElders.length) * 1000) / 10
        : 100;
  }

  res.json({ code: 0, data });
});

router.get("/errands", (req, res) => {
  const { start_date, end_date, village_id } = req.query;

  const now = dayjs();
  const defaultStart = now.subtract(30, "day").format("YYYY-MM-DD");
  const defaultEnd = now.format("YYYY-MM-DD");
  const s = start_date || defaultStart;
  const e = end_date || defaultEnd;

  if (village_id) {
    const village = db
      .prepare("SELECT * FROM villages WHERE id = ?")
      .get(village_id);
    if (!village)
      return res.status(404).json({ code: 404, message: "村落不存在" });

    const stats = db
      .prepare(
        `
      SELECT
        COUNT(*) as total_orders,
        SUM(CASE WHEN eo.status = 'delivered' THEN 1 ELSE 0 END) as delivered_orders,
        SUM(CASE WHEN eo.status = 'pending' THEN 1 ELSE 0 END) as pending_orders,
        SUM(CASE WHEN eo.status = 'accepted' THEN 1 ELSE 0 END) as accepted_orders,
        SUM(CASE WHEN eo.status = 'purchasing' THEN 1 ELSE 0 END) as purchasing_orders,
        SUM(CASE WHEN eo.status = 'cancelled' THEN 1 ELSE 0 END) as cancelled_orders,
        COALESCE(SUM(eo.total_budget), 0) as total_budget,
        COALESCE(SUM(CASE WHEN eo.status = 'delivered' THEN eo.total_actual ELSE 0 END), 0) as total_actual,
        COALESCE(SUM(CASE WHEN eo.status = 'delivered' THEN eo.total_actual ELSE 0 END), 0) / NULLIF(SUM(CASE WHEN eo.status = 'delivered' THEN 1 ELSE 0 END), 0) as avg_actual
      FROM errand_orders eo
      LEFT JOIN elders e ON eo.elder_id = e.id
      WHERE e.village_id = ? AND DATE(eo.created_at) BETWEEN ? AND ?
    `,
      )
      .get(village_id, s, e);

    const topItems = db
      .prepare(
        `
      SELECT ei.item_name, COUNT(*) as order_count, SUM(ei.quantity) as total_quantity,
        AVG(ei.actual_price) as avg_price
      FROM errand_items ei
      LEFT JOIN errand_orders eo ON ei.errand_order_id = eo.id
      LEFT JOIN elders e ON eo.elder_id = e.id
      WHERE e.village_id = ? AND DATE(eo.created_at) BETWEEN ? AND ? AND eo.status = 'delivered'
      GROUP BY ei.item_name
      ORDER BY order_count DESC
      LIMIT 10
    `,
      )
      .all(village_id, s, e);

    const elderErrands = db
      .prepare(
        `
      SELECT e.id as elder_id, e.name as elder_name,
        COUNT(eo.id) as order_count,
        COALESCE(SUM(eo.total_budget), 0) as total_budget,
        COALESCE(SUM(CASE WHEN eo.status = 'delivered' THEN eo.total_actual ELSE 0 END), 0) as total_actual,
        ea.balance as account_balance, ea.total_owed, ea.total_paid
      FROM elders e
      LEFT JOIN errand_orders eo ON e.id = eo.elder_id AND DATE(eo.created_at) BETWEEN ? AND ?
      LEFT JOIN errand_accounts ea ON e.id = ea.elder_id
      WHERE e.village_id = ?
      GROUP BY e.id
      HAVING order_count > 0
      ORDER BY total_actual DESC
    `,
      )
      .all(s, e, village_id);

    res.json({
      code: 0,
      data: {
        village: { id: village.id, name: village.name },
        period: { start_date: s, end_date: e },
        summary: {
          total_orders: stats.total_orders || 0,
          delivered_orders: stats.delivered_orders || 0,
          pending_orders: stats.pending_orders || 0,
          accepted_orders: stats.accepted_orders || 0,
          purchasing_orders: stats.purchasing_orders || 0,
          cancelled_orders: stats.cancelled_orders || 0,
          total_budget: Math.round((stats.total_budget || 0) * 100) / 100,
          total_actual: Math.round((stats.total_actual || 0) * 100) / 100,
          avg_actual: Math.round((stats.avg_actual || 0) * 100) / 100,
        },
        top_items: topItems,
        elder_errands: elderErrands.map((r) => ({
          ...r,
          total_budget: Math.round((r.total_budget || 0) * 100) / 100,
          total_actual: Math.round((r.total_actual || 0) * 100) / 100,
          account_balance: Math.round((r.account_balance || 0) * 100) / 100,
          total_owed: Math.round((r.total_owed || 0) * 100) / 100,
          total_paid: Math.round((r.total_paid || 0) * 100) / 100,
        })),
      },
    });
  }

  const rows = db
    .prepare(
      `
    SELECT
      v.id, v.name,
      COUNT(eo.id) as total_orders,
      SUM(CASE WHEN eo.status = 'delivered' THEN 1 ELSE 0 END) as delivered_orders,
      SUM(CASE WHEN eo.status = 'pending' THEN 1 ELSE 0 END) as pending_orders,
      SUM(CASE WHEN eo.status = 'cancelled' THEN 1 ELSE 0 END) as cancelled_orders,
      COALESCE(SUM(eo.total_budget), 0) as total_budget,
      COALESCE(SUM(CASE WHEN eo.status = 'delivered' THEN eo.total_actual ELSE 0 END), 0) as total_actual,
      COUNT(DISTINCT eo.elder_id) as served_elders
    FROM villages v
    LEFT JOIN elders e ON v.id = e.village_id
    LEFT JOIN errand_orders eo ON e.id = eo.elder_id AND DATE(eo.created_at) BETWEEN ? AND ?
    GROUP BY v.id
    ORDER BY total_orders DESC
  `,
    )
    .all(s, e);

  const data = rows.map((r) => ({
    id: r.id,
    name: r.name,
    total_orders: r.total_orders || 0,
    delivered_orders: r.delivered_orders || 0,
    pending_orders: r.pending_orders || 0,
    cancelled_orders: r.cancelled_orders || 0,
    total_budget: Math.round((r.total_budget || 0) * 100) / 100,
    total_actual: Math.round((r.total_actual || 0) * 100) / 100,
    served_elders: r.served_elders || 0,
    avg_order_actual:
      r.delivered_orders > 0
        ? Math.round(((r.total_actual || 0) / r.delivered_orders) * 100) / 100
        : 0,
  }));

  res.json({ code: 0, data });
});

router.get("/villages/:id", (req, res) => {
  const { start_date, end_date } = req.query;

  const now = dayjs();
  const defaultStart = now.subtract(30, "day").format("YYYY-MM-DD");
  const defaultEnd = now.format("YYYY-MM-DD");
  const s = start_date || defaultStart;
  const e = end_date || defaultEnd;

  const village = db
    .prepare("SELECT * FROM villages WHERE id = ?")
    .get(req.params.id);
  if (!village)
    return res.status(404).json({ code: 404, message: "村落不存在" });

  const stats = db
    .prepare(
      `
    SELECT
      COUNT(DISTINCT e.id) as total_elders,
      SUM(CASE WHEN e.is_living_alone = 1 THEN 1 ELSE 0 END) as alone_elders,
      SUM(CASE WHEN e.is_advanced_age = 1 THEN 1 ELSE 0 END) as advanced_elders,
      SUM(CASE WHEN e.is_disabled = 1 THEN 1 ELSE 0 END) as disabled_elders,
      COUNT(DISTINCT s.id) as steward_count,
      COUNT(DISTINCT d.id) as doctor_count
    FROM villages v
    LEFT JOIN elders e ON v.id = e.village_id
    LEFT JOIN stewards s ON v.id = s.village_id
    LEFT JOIN village_doctors d ON v.id = d.village_id
    WHERE v.id = ?
  `,
    )
    .get(req.params.id);

  const elders = db
    .prepare(
      `
    SELECT e.id, e.name, e.age, e.gender, e.is_living_alone, e.attention_level,
      e.is_disabled, e.disability_level, e.required_visit_freq,
      al.name as attention_level_name,
      (SELECT COUNT(*) FROM visit_plans vp WHERE vp.elder_id = e.id AND vp.plan_date BETWEEN ? AND ? AND vp.status IN ('visited', 'abnormal_pending', 'followed_up')) as visit_count,
      (SELECT COUNT(*) FROM abnormal_followups af WHERE af.elder_id = e.id AND af.status IN ('pending', 'in_progress')) as pending_followups
    FROM elders e
    LEFT JOIN attention_level_configs al ON e.attention_level = al.level
    WHERE e.village_id = ? ORDER BY e.attention_level DESC
  `,
    )
    .all(s, e, req.params.id);

  const thisWeekStart = dayjs().startOf("week").format("YYYY-MM-DD");
  const thisWeekEnd = dayjs().endOf("week").format("YYYY-MM-DD");

  const eldersWithWeekPlans = db
    .prepare(
      `
    SELECT e.id, e.required_visit_freq,
      COUNT(CASE WHEN vp.status != 'cancelled' AND vp.plan_date BETWEEN ? AND ? THEN 1 END) as current_week_plans
    FROM elders e
    LEFT JOIN visit_plans vp ON e.id = vp.elder_id
    WHERE e.village_id = ?
    GROUP BY e.id
  `,
    )
    .all(thisWeekStart, thisWeekEnd, req.params.id);

  const weekPlanMap = {};
  for (const ep of eldersWithWeekPlans) {
    weekPlanMap[ep.id] = ep;
  }

  const dailyVisits = db
    .prepare(
      `
    SELECT DATE(vr.visit_date) as date, COUNT(*) as count,
      SUM(CASE WHEN vr.has_abnormal = 1 THEN 1 ELSE 0 END) as abnormal_count
    FROM visit_records vr
    LEFT JOIN elders e ON vr.elder_id = e.id
    WHERE e.village_id = ? AND DATE(vr.visit_date) BETWEEN ? AND ?
    GROUP BY DATE(vr.visit_date) ORDER BY date DESC
  `,
    )
    .all(req.params.id, s, e);

  const eldersData = elders.map((ed) => {
    const wp = weekPlanMap[ed.id] || {};
    const expectedWeek = FREQ_EXPECTED_PER_WEEK[ed.required_visit_freq] || 1;
    const actualWeek = wp.current_week_plans || 0;
    return {
      ...ed,
      visit_count: ed.visit_count || 0,
      pending_followups: ed.pending_followups || 0,
      required_visit_freq: ed.required_visit_freq,
      attention_level_name: ed.attention_level_name,
      current_week_plans: actualWeek,
      expected_plans_per_week: expectedWeek,
      freq_mismatch: ed.attention_level >= 2 && actualWeek < expectedWeek,
    };
  });

  const highAttentionElders = eldersData.filter(
    (ed) => ed.attention_level >= 2,
  );
  const adequateCount = highAttentionElders.filter(
    (ed) => !ed.freq_mismatch,
  ).length;
  const freqMismatchElders = eldersData.filter((ed) => ed.freq_mismatch);

  res.json({
    code: 0,
    data: {
      village,
      summary: {
        total_elders: stats.total_elders || 0,
        alone_elders: stats.alone_elders || 0,
        advanced_elders: stats.advanced_elders || 0,
        disabled_elders: stats.disabled_elders || 0,
        steward_count: stats.steward_count || 0,
        doctor_count: stats.doctor_count || 0,
        freq_mismatch_count: freqMismatchElders.length,
        freq_adequacy_rate:
          highAttentionElders.length > 0
            ? Math.round((adequateCount / highAttentionElders.length) * 1000) /
              10
            : 100,
      },
      elders: eldersData,
      freq_mismatch_elders: freqMismatchElders,
      daily_visits: dailyVisits,
    },
  });
});

router.get("/stewards", (req, res) => {
  const { start_date, end_date, village_id } = req.query;

  const now = dayjs();
  const defaultStart = now.subtract(30, "day").format("YYYY-MM-DD");
  const defaultEnd = now.format("YYYY-MM-DD");
  const s = start_date || defaultStart;
  const e = end_date || defaultEnd;

  let villageFilter = "";
  const params = [s, e, s, e, s, e, s, e, s, e];
  if (village_id) {
    villageFilter = " AND s.village_id = ?";
    params.push(village_id);
  }

  const rows = db
    .prepare(
      `
    SELECT s.id, s.name, s.phone, s.status,
      v.name as village_name,
      COUNT(DISTINCT vp.elder_id) as served_elders,
      COUNT(DISTINCT CASE WHEN vp.plan_date BETWEEN ? AND ? AND vp.status IN ('visited', 'abnormal_pending', 'followed_up') THEN vp.id END) as completed_visits,
      COUNT(DISTINCT CASE WHEN vp.plan_date BETWEEN ? AND ? AND vp.status != 'cancelled' THEN vp.id END) as total_assigned,
      COUNT(DISTINCT CASE WHEN vr.id IS NOT NULL AND DATE(vr.visit_date) BETWEEN ? AND ? THEN vr.id END) as records_count,
      COUNT(DISTINCT CASE WHEN vr.id IS NOT NULL AND DATE(vr.visit_date) BETWEEN ? AND ? AND vr.has_abnormal = 1 THEN vr.id END) as abnormal_count,
      COUNT(DISTINCT CASE WHEN af.id IS NOT NULL AND DATE(af.created_at) BETWEEN ? AND ? THEN af.id END) as followups_assigned
    FROM stewards s
    LEFT JOIN villages v ON s.village_id = v.id
    LEFT JOIN visit_plans vp ON s.id = vp.steward_id
    LEFT JOIN visit_records vr ON vp.id = vr.plan_id
    LEFT JOIN abnormal_followups af ON s.id = af.assigned_to_id AND af.assigned_to_type = 'steward'
    WHERE 1=1 ${villageFilter}
    GROUP BY s.id
    ORDER BY completed_visits DESC
  `,
    )
    .all(...params);

  const data = rows.map((r) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    status: r.status,
    village_name: r.village_name || "",
    served_elders: r.served_elders || 0,
    total_assigned: r.total_assigned || 0,
    completed_visits: r.completed_visits || 0,
    completion_rate:
      r.total_assigned > 0
        ? Math.round(((r.completed_visits || 0) / r.total_assigned) * 1000) / 10
        : 0,
    records_count: r.records_count || 0,
    abnormal_count: r.abnormal_count || 0,
    followups_assigned: r.followups_assigned || 0,
  }));

  res.json({ code: 0, data });
});

module.exports = router;
