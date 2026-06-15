const express = require("express");
const router = express.Router();
const db = require("../models/db");

router.get("/villages", (req, res) => {
  const { remote } = req.query;
  let sql = "SELECT * FROM villages WHERE 1=1";
  const params = [];
  if (remote !== undefined) {
    sql += " AND is_remote = ?";
    params.push(remote === "true" || remote === "1" ? 1 : 0);
  }
  sql += " ORDER BY id";
  const rows = db.prepare(sql).all(...params);
  res.json({ code: 0, data: rows });
});

router.get("/villages/:id", (req, res) => {
  const row = db
    .prepare("SELECT * FROM villages WHERE id = ?")
    .get(req.params.id);
  if (!row) return res.status(404).json({ code: 404, message: "村落不存在" });
  res.json({ code: 0, data: row });
});

router.post("/villages", (req, res) => {
  const { name, district, is_remote, distance_km } = req.body;
  if (!name)
    return res.status(400).json({ code: 400, message: "村名不能为空" });
  const result = db
    .prepare(
      "INSERT INTO villages (name, district, is_remote, distance_km) VALUES (?, ?, ?, ?)",
    )
    .run(
      name,
      district || "",
      is_remote !== undefined ? is_remote : 1,
      distance_km || 0,
    );
  res.json({ code: 0, data: { id: result.lastInsertRowid } });
});

router.get("/service-items", (req, res) => {
  const { category } = req.query;
  let sql = "SELECT * FROM service_items WHERE 1=1";
  const params = [];
  if (category) {
    sql += " AND category = ?";
    params.push(category);
  }
  const rows = db.prepare(sql).all(...params);
  res.json({ code: 0, data: rows });
});

router.get("/attention-levels", (req, res) => {
  const rows = db
    .prepare("SELECT * FROM attention_level_configs ORDER BY level")
    .all();
  res.json({ code: 0, data: rows });
});

router.get("/stewards", (req, res) => {
  const { village_id, status } = req.query;
  let sql = `
    SELECT s.*, v.name as village_name 
    FROM stewards s LEFT JOIN villages v ON s.village_id = v.id 
    WHERE 1=1
  `;
  const params = [];
  if (village_id) {
    sql += " AND s.village_id = ?";
    params.push(village_id);
  }
  if (status) {
    sql += " AND s.status = ?";
    params.push(status);
  }
  sql += " ORDER BY s.id";
  const rows = db.prepare(sql).all(...params);
  res.json({ code: 0, data: rows });
});

router.get("/stewards/:id", (req, res) => {
  const row = db
    .prepare(
      `
    SELECT s.*, v.name as village_name 
    FROM stewards s LEFT JOIN villages v ON s.village_id = v.id 
    WHERE s.id = ?
  `,
    )
    .get(req.params.id);
  if (!row) return res.status(404).json({ code: 404, message: "管家不存在" });
  res.json({ code: 0, data: row });
});

router.post("/stewards", (req, res) => {
  const { name, phone, village_id, service_scope, status } = req.body;
  if (!name)
    return res.status(400).json({ code: 400, message: "姓名不能为空" });
  const result = db
    .prepare(
      "INSERT INTO stewards (name, phone, village_id, service_scope, status) VALUES (?, ?, ?, ?, ?)",
    )
    .run(
      name,
      phone || "",
      village_id || null,
      service_scope || "",
      status || "active",
    );
  res.json({ code: 0, data: { id: result.lastInsertRowid } });
});

router.get("/doctors", (req, res) => {
  const { village_id } = req.query;
  let sql = `
    SELECT d.*, v.name as village_name 
    FROM village_doctors d LEFT JOIN villages v ON d.village_id = v.id 
    WHERE 1=1
  `;
  const params = [];
  if (village_id) {
    sql += " AND d.village_id = ?";
    params.push(village_id);
  }
  const rows = db.prepare(sql).all(...params);
  res.json({ code: 0, data: rows });
});

router.post("/doctors", (req, res) => {
  const { name, phone, village_id, clinic } = req.body;
  if (!name)
    return res.status(400).json({ code: 400, message: "姓名不能为空" });
  const result = db
    .prepare(
      "INSERT INTO village_doctors (name, phone, village_id, clinic) VALUES (?, ?, ?, ?)",
    )
    .run(name, phone || "", village_id || null, clinic || "");
  res.json({ code: 0, data: { id: result.lastInsertRowid } });
});

module.exports = router;
