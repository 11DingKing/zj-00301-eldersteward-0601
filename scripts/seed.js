const db = require("../models/db");
const dayjs = require("dayjs");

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
  if (score >= 4) return { level: 4, freq: "daily" };
  if (score >= 3) return { level: 3, freq: "semiweekly" };
  if (score >= 2) return { level: 2, freq: "weekly" };
  return { level: 1, freq: "biweekly" };
};

const seed = () => {
  const checkVillages = db
    .prepare("SELECT COUNT(*) as count FROM villages")
    .get();
  if (checkVillages.count > 0) {
    console.log(
      "种子数据已存在，跳过初始化。如需重新初始化，请先删除 data/elder-steward.db 文件。",
    );
    return;
  }

  const insertVillage = db.prepare(
    "INSERT INTO villages (name, district, is_remote, distance_km) VALUES (?, ?, ?, ?)",
  );
  const villages = [
    ["云顶村", "青云乡", 1, 12.5],
    ["雾峰村", "青云乡", 1, 18.3],
    ["溪口村", "青云乡", 0, 3.2],
    ["松林村", "青云乡", 1, 8.7],
    ["石寨村", "青云乡", 1, 15.6],
  ];
  const villageIds = villages.map(
    (v) => insertVillage.run(...v).lastInsertRowid,
  );
  console.log(`插入村落数据: ${villages.length} 个 ✓`);

  const insertSteward = db.prepare(
    "INSERT INTO stewards (name, phone, village_id, service_scope, status) VALUES (?, ?, ?, ?, ?)",
  );
  const stewards = [
    ["李秀英", "138****1001", villageIds[0], "云顶村全村", "active"],
    ["王桂芳", "138****1002", villageIds[1], "雾峰村全村", "active"],
    ["张菊花", "138****1003", villageIds[2], "溪口村全村", "active"],
    ["刘玉兰", "138****1004", villageIds[3], "松林村全村", "active"],
    ["陈冬梅", "138****1005", villageIds[4], "石寨村全村", "active"],
  ];
  const stewardIds = stewards.map(
    (s) => insertSteward.run(...s).lastInsertRowid,
  );
  console.log(`插入管家数据: ${stewards.length} 位 ✓`);

  const insertDoctor = db.prepare(
    "INSERT INTO village_doctors (name, phone, village_id, clinic) VALUES (?, ?, ?, ?)",
  );
  const doctors = [
    ["赵村医", "139****2001", villageIds[0], "云顶村卫生室"],
    ["孙村医", "139****2002", villageIds[1], "雾峰村卫生室"],
    ["周村医", "139****2003", villageIds[2], "溪口村卫生室"],
    ["吴村医", "139****2004", villageIds[3], "松林村卫生室"],
    ["郑村医", "139****2005", villageIds[4], "石寨村卫生室"],
  ];
  doctors.map((d) => insertDoctor.run(...d));
  console.log(`插入村医数据: ${doctors.length} 位 ✓`);

  const insertElder = db.prepare(`
    INSERT INTO elders (name, gender, age, id_card, phone, village_id, address,
      is_living_alone, is_advanced_age, is_disabled, disability_level,
      chronic_disease, attention_level, required_visit_freq, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const eldersData = [
    {
      name: "张大爷",
      gender: "男",
      age: 82,
      id_card: "330123194301010001",
      phone: "无",
      villageIdx: 0,
      address: "云顶村东头1号",
      is_living_alone: 1,
      is_advanced_age: 1,
      is_disabled: 0,
      disability_level: "",
      chronic_disease: "高血压",
      notes: "子女在外务工，听力稍差",
    },
    {
      name: "李奶奶",
      gender: "女",
      age: 78,
      id_card: "330123194702020002",
      phone: "136****3001",
      villageIdx: 0,
      address: "云顶村西头5号",
      is_living_alone: 1,
      is_advanced_age: 0,
      is_disabled: 1,
      disability_level: "中度",
      chronic_disease: "高血压、糖尿病",
      notes: "左腿行动不便，需搀扶",
    },
    {
      name: "王爷爷",
      gender: "男",
      age: 88,
      id_card: "330123193703030003",
      phone: "136****3002",
      villageIdx: 1,
      address: "雾峰村半山腰",
      is_living_alone: 1,
      is_advanced_age: 1,
      is_disabled: 1,
      disability_level: "重度",
      chronic_disease: "冠心病、高血压",
      notes: "长期卧床，需重点关注",
    },
    {
      name: "赵奶奶",
      gender: "女",
      age: 75,
      id_card: "330123195004040004",
      phone: "无",
      villageIdx: 1,
      address: "雾峰村老槐树旁",
      is_living_alone: 1,
      is_advanced_age: 0,
      is_disabled: 0,
      disability_level: "",
      chronic_disease: "关节炎",
      notes: "有一只老猫陪伴",
    },
    {
      name: "刘大爷",
      gender: "男",
      age: 80,
      id_card: "330123194505050005",
      phone: "136****3003",
      villageIdx: 2,
      address: "溪口村老街12号",
      is_living_alone: 1,
      is_advanced_age: 1,
      is_disabled: 0,
      disability_level: "",
      chronic_disease: "无",
      notes: "身体硬朗，喜欢遛弯",
    },
    {
      name: "陈奶奶",
      gender: "女",
      age: 72,
      id_card: "330123195306060006",
      phone: "136****3004",
      villageIdx: 3,
      address: "松林村松树下",
      is_living_alone: 1,
      is_advanced_age: 0,
      is_disabled: 1,
      disability_level: "轻度",
      chronic_disease: "糖尿病",
      notes: "视力不好，需协助读药盒",
    },
    {
      name: "杨爷爷",
      gender: "男",
      age: 85,
      id_card: "330123194007070007",
      phone: "无",
      villageIdx: 3,
      address: "松林村后山",
      is_living_alone: 1,
      is_advanced_age: 1,
      is_disabled: 1,
      disability_level: "中度",
      chronic_disease: "肺气肿、高血压",
      notes: "子女每月寄钱回来",
    },
    {
      name: "黄奶奶",
      gender: "女",
      age: 79,
      id_card: "330123194608080008",
      phone: "136****3005",
      villageIdx: 4,
      address: "石寨村寨子口",
      is_living_alone: 1,
      is_advanced_age: 0,
      is_disabled: 0,
      disability_level: "",
      chronic_disease: "胃病",
      notes: "喜欢做针线活",
    },
    {
      name: "周大爷",
      gender: "男",
      age: 91,
      id_card: "330123193409090009",
      phone: "无",
      villageIdx: 4,
      address: "石寨村老寨子",
      is_living_alone: 1,
      is_advanced_age: 1,
      is_disabled: 1,
      disability_level: "重度",
      chronic_disease: "脑梗塞后遗症",
      notes: "瘫痪在床，全靠照护",
    },
    {
      name: "吴奶奶",
      gender: "女",
      age: 68,
      id_card: "330123195710100010",
      phone: "136****3006",
      villageIdx: 0,
      address: "云顶村中间",
      is_living_alone: 0,
      is_advanced_age: 0,
      is_disabled: 0,
      disability_level: "",
      chronic_disease: "无",
      notes: "与老伴同住，非独居，偶尔需要服务",
    },
  ];

  const elderIds = [];
  for (const e of eldersData) {
    const levelResult = calculateAttentionLevel(e);
    const id = insertElder.run(
      e.name,
      e.gender,
      e.age,
      e.id_card,
      e.phone,
      villageIds[e.villageIdx],
      e.address,
      e.is_living_alone,
      e.is_advanced_age,
      e.is_disabled,
      e.disability_level,
      e.chronic_disease,
      levelResult.level,
      levelResult.freq,
      e.notes,
    ).lastInsertRowid;
    elderIds.push({ id, villageIdx: e.villageIdx, freq: levelResult.freq });
  }
  console.log(`插入老人档案数据: ${eldersData.length} 位 ✓`);

  const insertPlan = db.prepare(`
    INSERT INTO visit_plans (elder_id, steward_id, plan_date, plan_week, time_slot, status, scheduled_services, notes)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const today = dayjs();
  const thisWeekStart = today.startOf("week");
  const nextWeekStart = thisWeekStart.add(7, "day");

  const freqDaysMap = {
    daily: [0, 1, 2, 3, 4, 5, 6],
    semiweekly: [0, 2, 4],
    weekly: [2],
    biweekly: [3],
  };

  const timeSlots = [
    "上午 8:00-9:30",
    "上午 9:30-11:00",
    "下午 14:00-15:30",
    "下午 15:30-17:00",
  ];

  const servicesForFreq = {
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
      "血压测量,清洁卫生,陪聊,助餐",
    ],
    weekly: ["血压测量,理发,剪指甲,代购,陪聊"],
    biweekly: ["血压测量,剪指甲,代购,陪聊"],
  };

  let planCount = 0;
  for (let weekOffset = 0; weekOffset < 2; weekOffset++) {
    const weekStart = weekOffset === 0 ? thisWeekStart : nextWeekStart;
    const weekLabel = weekOffset === 0 ? "本周" : "下周";

    for (let i = 0; i < elderIds.length; i++) {
      const elder = elderIds[i];
      const { villageIdx } = eldersData[i];
      const stewardId = stewardIds[villageIdx];
      const days = freqDaysMap[elder.freq] || [2];

      for (let d = 0; d < days.length; d++) {
        const dayOfWeek = days[d];
        const planDate = weekStart.add(dayOfWeek, "day").format("YYYY-MM-DD");
        const timeSlot = timeSlots[(i + d) % timeSlots.length];
        const servicesArr =
          servicesForFreq[elder.freq] || servicesForFreq.weekly;
        const scheduledServices = servicesArr[d % servicesArr.length];

        let status = "scheduled";
        const planDay = weekStart.add(dayOfWeek, "day");
        if (planDay.isBefore(today, "day")) {
          status = Math.random() > 0.3 ? "visited" : "cancelled";
        } else if (planDay.isSame(today, "day") && Math.random() > 0.6) {
          status = "visited";
        }

        const planWeek = `${weekStart.format("YYYY-MM-DD")} 至 ${weekStart.add(6, "day").format("YYYY-MM-DD")} (${weekLabel})`;

        insertPlan.run(
          elder.id,
          stewardId,
          planDate,
          planWeek,
          timeSlot,
          status,
          scheduledServices,
          `关注等级自动排期，${elder.freq === "daily" ? "每日" : elder.freq === "semiweekly" ? "每周3次" : elder.freq === "weekly" ? "每周1次" : "每2周1次"}`,
        );
        planCount++;
      }
    }
  }

  console.log(`插入上门计划数据: ${planCount} 条 ✓`);

  const insertErrandOrder = db.prepare(`
    INSERT INTO errand_orders (elder_id, submitted_by, submitter_name, submitter_phone, steward_id, plan_id, visit_record_id, status, total_budget, total_actual, is_fully_fulfilled, unfulfilled_reason, notes, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertErrandItem = db.prepare(`
    INSERT INTO errand_items (errand_order_id, item_name, quantity, budget_price, actual_price, is_fulfilled, unfulfilled_reason, remark)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `);

  const insertErrandAccount = db.prepare(`
    INSERT INTO errand_accounts (elder_id, balance, total_paid, total_owed)
    VALUES (?, ?, ?, ?)
  `);

  const insertErrandAccountLog = db.prepare(`
    INSERT INTO errand_account_logs (elder_id, errand_order_id, amount, direction, log_type, description, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `);

  const errandSeeds = [
    {
      elderIdx: 0,
      submitted_by: "family",
      submitter_name: "张明",
      submitter_phone: "137****4001",
      status: "delivered",
      items: [
        {
          item_name: "降压药（氨氯地平）",
          quantity: "2盒",
          budget_price: 36,
          actual_price: 34,
          is_fulfilled: 1,
        },
        {
          item_name: "酱油",
          quantity: "1瓶",
          budget_price: 10,
          actual_price: 9,
          is_fulfilled: 1,
        },
      ],
    },
    {
      elderIdx: 0,
      submitted_by: "elder",
      submitter_name: "张大爷",
      submitter_phone: "无",
      status: "delivered",
      items: [
        {
          item_name: "卫生纸",
          quantity: "1提",
          budget_price: 15,
          actual_price: 14,
          is_fulfilled: 1,
        },
        {
          item_name: "牙膏",
          quantity: "1支",
          budget_price: 8,
          actual_price: 8,
          is_fulfilled: 1,
        },
        {
          item_name: "盐",
          quantity: "2袋",
          budget_price: 4,
          actual_price: 3,
          is_fulfilled: 1,
        },
      ],
    },
    {
      elderIdx: 1,
      submitted_by: "family",
      submitter_name: "李小红",
      submitter_phone: "138****5001",
      status: "delivered",
      items: [
        {
          item_name: "降糖药（二甲双胍）",
          quantity: "3盒",
          budget_price: 45,
          actual_price: 42,
          is_fulfilled: 1,
        },
        {
          item_name: "大米",
          quantity: "10斤",
          budget_price: 30,
          actual_price: 28,
          is_fulfilled: 1,
        },
        {
          item_name: "洗衣液",
          quantity: "1瓶",
          budget_price: 15,
          actual_price: 0,
          is_fulfilled: 0,
          unfulfilled_reason: "超市缺货",
        },
      ],
    },
    {
      elderIdx: 2,
      submitted_by: "family",
      submitter_name: "王建国",
      submitter_phone: "139****6001",
      status: "delivered",
      items: [
        {
          item_name: "降压药（硝苯地平）",
          quantity: "2盒",
          budget_price: 28,
          actual_price: 26,
          is_fulfilled: 1,
        },
        {
          item_name: "成人纸尿裤",
          quantity: "1包",
          budget_price: 50,
          actual_price: 48,
          is_fulfilled: 1,
        },
        {
          item_name: "牛奶",
          quantity: "1箱",
          budget_price: 45,
          actual_price: 43,
          is_fulfilled: 1,
        },
      ],
    },
    {
      elderIdx: 4,
      submitted_by: "elder",
      submitter_name: "刘大爷",
      submitter_phone: "136****3003",
      status: "accepted",
      items: [
        {
          item_name: "食用油",
          quantity: "1桶",
          budget_price: 55,
          actual_price: null,
          is_fulfilled: 0,
        },
        {
          item_name: "酱油",
          quantity: "1瓶",
          budget_price: 10,
          actual_price: null,
          is_fulfilled: 0,
        },
      ],
    },
    {
      elderIdx: 5,
      submitted_by: "family",
      submitter_name: "陈小明",
      submitter_phone: "136****7001",
      status: "pending",
      items: [
        {
          item_name: "胰岛素笔芯",
          quantity: "1支",
          budget_price: 65,
          actual_price: null,
          is_fulfilled: 0,
        },
        {
          item_name: "酒精棉片",
          quantity: "1盒",
          budget_price: 12,
          actual_price: null,
          is_fulfilled: 0,
        },
      ],
    },
    {
      elderIdx: 8,
      submitted_by: "family",
      submitter_name: "周小军",
      submitter_phone: "136****8001",
      status: "delivered",
      items: [
        {
          item_name: "流食营养粉",
          quantity: "2罐",
          budget_price: 120,
          actual_price: 115,
          is_fulfilled: 1,
        },
        {
          item_name: "成人纸尿裤",
          quantity: "2包",
          budget_price: 100,
          actual_price: 96,
          is_fulfilled: 1,
        },
        {
          item_name: "湿巾",
          quantity: "3包",
          budget_price: 24,
          actual_price: 22,
          is_fulfilled: 1,
        },
      ],
    },
    {
      elderIdx: 7,
      submitted_by: "elder",
      submitter_name: "黄奶奶",
      submitter_phone: "136****3005",
      status: "purchasing",
      items: [
        {
          item_name: "胃药（奥美拉唑）",
          quantity: "1盒",
          budget_price: 22,
          actual_price: null,
          is_fulfilled: 0,
        },
        {
          item_name: "醋",
          quantity: "1瓶",
          budget_price: 6,
          actual_price: null,
          is_fulfilled: 0,
        },
      ],
    },
  ];

  let errandCount = 0;
  for (const es of errandSeeds) {
    const elderId = elderIds[es.elderIdx].id;
    const villageIdx = eldersData[es.elderIdx].villageIdx;
    const stewardId = stewardIds[villageIdx];

    const totalBudget = es.items.reduce((s, i) => s + (i.budget_price || 0), 0);
    const totalActual =
      es.status === "delivered"
        ? es.items.reduce((s, i) => s + (i.actual_price || 0), 0)
        : 0;
    const isFullyFulfilled =
      es.status === "delivered" ? es.items.every((i) => i.is_fulfilled) : 0;

    const createdAt = dayjs()
      .subtract(Math.floor(Math.random() * 15), "day")
      .format("YYYY-MM-DD HH:mm:ss");

    const orderId = insertErrandOrder.run(
      elderId,
      es.submitted_by,
      es.submitter_name,
      es.submitter_phone,
      es.status !== "pending" ? stewardId : null,
      null,
      null,
      es.status,
      totalBudget,
      totalActual,
      isFullyFulfilled ? 1 : 0,
      isFullyFulfilled ? "" : es.status === "delivered" ? "部分缺货" : "",
      "",
      createdAt,
    ).lastInsertRowid;

    for (const item of es.items) {
      insertErrandItem.run(
        orderId,
        item.item_name,
        item.quantity,
        item.budget_price,
        item.actual_price,
        item.is_fulfilled,
        item.unfulfilled_reason || "",
        "",
      );
    }

    if (es.status === "delivered" && totalActual > 0) {
      const accountExists = db
        .prepare("SELECT id FROM errand_accounts WHERE elder_id = ?")
        .get(elderId);
      if (!accountExists) {
        insertErrandAccount.run(elderId, 0, 0, 0);
      }

      db.prepare(
        "UPDATE errand_accounts SET total_owed = total_owed + ?, balance = balance - ? WHERE elder_id = ?",
      ).run(totalActual, totalActual, elderId);

      insertErrandAccountLog.run(
        elderId,
        orderId,
        totalActual,
        "out",
        "purchase",
        `代购消费 ¥${totalActual.toFixed(2)}`,
        createdAt,
      );

      const paymentAmount = Math.round(
        totalActual * (0.3 + Math.random() * 0.7),
      );
      if (paymentAmount > 0) {
        db.prepare(
          "UPDATE errand_accounts SET total_paid = total_paid + ?, balance = balance + ? WHERE elder_id = ?",
        ).run(paymentAmount, paymentAmount, elderId);

        insertErrandAccountLog.run(
          elderId,
          orderId,
          paymentAmount,
          "in",
          "payment",
          `家属代付 ¥${paymentAmount.toFixed(2)}`,
          dayjs(createdAt).add(1, "day").format("YYYY-MM-DD HH:mm:ss"),
        );
      }
    }

    errandCount++;
  }

  console.log(`插入代购数据: ${errandCount} 单 ✓`);

  console.log("\n=== 种子数据初始化完成 ===");
  console.log(`- 村落: ${villages.length} 个`);
  console.log(`- 管家: ${stewards.length} 位`);
  console.log(`- 村医: ${doctors.length} 位`);
  console.log(
    `- 老人: ${eldersData.length} 位（其中独居 ${eldersData.filter((e) => e.is_living_alone).length} 位）`,
  );
  console.log(`- 上门计划: ${planCount} 条（含本周和下周）`);
  console.log(`- 代购单: ${errandCount} 单`);
};

if (require.main === module) {
  seed();
}

module.exports = { seed, calculateAttentionLevel };
