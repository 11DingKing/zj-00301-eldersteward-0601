const db = require("../models/db");

const initTables = () => {
  db.exec(`
    CREATE TABLE IF NOT EXISTS villages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      district TEXT,
      is_remote INTEGER DEFAULT 1,
      distance_km REAL DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS elders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      gender TEXT CHECK(gender IN ('男', '女')),
      age INTEGER,
      id_card TEXT UNIQUE,
      phone TEXT,
      village_id INTEGER,
      address TEXT,
      is_living_alone INTEGER DEFAULT 0,
      is_advanced_age INTEGER DEFAULT 0,
      is_disabled INTEGER DEFAULT 0,
      disability_level TEXT,
      chronic_disease TEXT,
      attention_level INTEGER DEFAULT 1,
      required_visit_freq TEXT DEFAULT 'biweekly',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS stewards (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      village_id INTEGER,
      service_scope TEXT,
      status TEXT DEFAULT 'active',
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS village_doctors (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      phone TEXT,
      village_id INTEGER,
      clinic TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS visit_plans (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      elder_id INTEGER NOT NULL,
      steward_id INTEGER NOT NULL,
      plan_date TEXT NOT NULL,
      plan_week TEXT,
      time_slot TEXT,
      status TEXT DEFAULT 'scheduled' CHECK(status IN ('scheduled', 'visited', 'abnormal_pending', 'followed_up', 'cancelled')),
      scheduled_services TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (elder_id) REFERENCES elders(id),
      FOREIGN KEY (steward_id) REFERENCES stewards(id)
    );

    CREATE TABLE IF NOT EXISTS service_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT,
      description TEXT
    );

    CREATE TABLE IF NOT EXISTS visit_records (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      plan_id INTEGER NOT NULL UNIQUE,
      elder_id INTEGER NOT NULL,
      steward_id INTEGER NOT NULL,
      visit_date TEXT DEFAULT (datetime('now', 'localtime')),
      blood_pressure_systolic INTEGER,
      blood_pressure_diastolic INTEGER,
      heart_rate INTEGER,
      body_condition TEXT,
      has_abnormal INTEGER DEFAULT 0,
      abnormal_description TEXT,
      services_performed TEXT,
      purchase_items TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (plan_id) REFERENCES visit_plans(id),
      FOREIGN KEY (elder_id) REFERENCES elders(id),
      FOREIGN KEY (steward_id) REFERENCES stewards(id)
    );

    CREATE TABLE IF NOT EXISTS abnormal_followups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      visit_record_id INTEGER NOT NULL,
      elder_id INTEGER NOT NULL,
      abnormal_type TEXT,
      description TEXT,
      assigned_to_type TEXT CHECK(assigned_to_type IN ('steward', 'doctor')),
      assigned_to_id INTEGER,
      priority TEXT DEFAULT 'normal',
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'in_progress', 'resolved', 'closed')),
      follow_up_result TEXT,
      follow_up_date TEXT,
      due_date TEXT,
      escalation_note TEXT,
      escalated_from_village_id INTEGER,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (visit_record_id) REFERENCES visit_records(id),
      FOREIGN KEY (elder_id) REFERENCES elders(id),
      FOREIGN KEY (escalated_from_village_id) REFERENCES villages(id)
    );

    CREATE TABLE IF NOT EXISTS errand_orders (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      elder_id INTEGER NOT NULL,
      submitted_by TEXT CHECK(submitted_by IN ('elder', 'family')) DEFAULT 'elder',
      submitter_name TEXT,
      submitter_phone TEXT,
      steward_id INTEGER,
      plan_id INTEGER,
      visit_record_id INTEGER,
      status TEXT DEFAULT 'pending' CHECK(status IN ('pending', 'accepted', 'purchasing', 'delivered', 'cancelled')),
      total_budget REAL DEFAULT 0,
      total_actual REAL DEFAULT 0,
      is_fully_fulfilled INTEGER DEFAULT 0,
      unfulfilled_reason TEXT,
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (elder_id) REFERENCES elders(id),
      FOREIGN KEY (steward_id) REFERENCES stewards(id),
      FOREIGN KEY (plan_id) REFERENCES visit_plans(id),
      FOREIGN KEY (visit_record_id) REFERENCES visit_records(id)
    );

    CREATE TABLE IF NOT EXISTS errand_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      errand_order_id INTEGER NOT NULL,
      item_name TEXT NOT NULL,
      quantity TEXT DEFAULT '1',
      budget_price REAL DEFAULT 0,
      actual_price REAL,
      is_fulfilled INTEGER DEFAULT 0,
      unfulfilled_reason TEXT,
      remark TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (errand_order_id) REFERENCES errand_orders(id)
    );

    CREATE TABLE IF NOT EXISTS errand_accounts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      elder_id INTEGER NOT NULL UNIQUE,
      balance REAL DEFAULT 0,
      total_paid REAL DEFAULT 0,
      total_owed REAL DEFAULT 0,
      last_settled_at TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (elder_id) REFERENCES elders(id)
    );

    CREATE TABLE IF NOT EXISTS errand_account_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      elder_id INTEGER NOT NULL,
      errand_order_id INTEGER,
      amount REAL NOT NULL,
      direction TEXT CHECK(direction IN ('in', 'out')) NOT NULL,
      log_type TEXT CHECK(log_type IN ('purchase', 'payment', 'settlement', 'adjustment')) NOT NULL,
      description TEXT,
      created_at TEXT DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (elder_id) REFERENCES elders(id),
      FOREIGN KEY (errand_order_id) REFERENCES errand_orders(id)
    );

    CREATE TABLE IF NOT EXISTS attention_level_configs (
      level INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      description TEXT,
      visit_frequency TEXT,
      conditions TEXT
    );
  `);

  const afColumns = db.prepare("PRAGMA table_info(abnormal_followups)").all();
  const afColNames = afColumns.map((c) => c.name);
  if (!afColNames.includes("escalation_note")) {
    db.exec("ALTER TABLE abnormal_followups ADD COLUMN escalation_note TEXT");
  }
  if (!afColNames.includes("escalated_from_village_id")) {
    db.exec(
      "ALTER TABLE abnormal_followups ADD COLUMN escalated_from_village_id INTEGER REFERENCES villages(id)",
    );
  }

  const serviceItems = [
    ["血压测量", "健康检查", "测量收缩压和舒张压"],
    ["理发", "生活照料", "剪发服务"],
    ["剪指甲", "生活照料", "修剪手指甲和脚趾甲"],
    ["代购", "代买代办", "代买生活用品、药品等"],
    ["清洁卫生", "生活照料", "打扫房间、整理衣物"],
    ["助餐", "生活照料", "协助用餐或送餐"],
    ["陪聊", "精神慰藉", "陪伴聊天解闷"],
    ["用药提醒", "健康检查", "提醒按时服药"],
    ["血糖测量", "健康检查", "测量血糖值"],
    ["体温测量", "健康检查", "测量体温"],
  ];

  const checkItems = db
    .prepare("SELECT COUNT(*) as count FROM service_items")
    .get();
  if (checkItems.count === 0) {
    const insertItem = db.prepare(
      "INSERT INTO service_items (name, category, description) VALUES (?, ?, ?)",
    );
    const insertMany = db.transaction((items) => {
      for (const item of items) insertItem.run(...item);
    });
    insertMany(serviceItems);
  }

  const levelConfigs = [
    [1, "一般关注", "身体健康，有家人照料", "biweekly", "非独居且非高龄非失能"],
    [2, "重点关注", "独居或高龄", "weekly", "独居或高龄，无严重失能"],
    [
      3,
      "特殊关注",
      "独居+高龄/失能",
      "semiweekly",
      "独居且高龄，或中度以上失能",
    ],
    [
      4,
      "紧急关注",
      "独居+高龄+失能",
      "daily",
      "独居+高龄+重度失能，或有严重慢性病",
    ],
  ];

  const checkLevels = db
    .prepare("SELECT COUNT(*) as count FROM attention_level_configs")
    .get();
  if (checkLevels.count === 0) {
    const insertLevel = db.prepare(
      "INSERT INTO attention_level_configs (level, name, description, visit_frequency, conditions) VALUES (?, ?, ?, ?, ?)",
    );
    const insertMany = db.transaction((levels) => {
      for (const level of levels) insertLevel.run(...level);
    });
    insertMany(levelConfigs);
  }

  console.log("数据库表初始化完成 ✓");
};

if (require.main === module) {
  initTables();
  console.log("数据库初始化成功！");
}

module.exports = initTables;
