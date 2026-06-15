const express = require("express");
const cors = require("cors");
const morgan = require("morgan");
const path = require("path");
const fs = require("fs");

const initTables = require("./scripts/init-db");
const { seed } = require("./scripts/seed");

const dataDir = path.join(__dirname, "data");
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

initTables();
seed();

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(morgan("dev"));

app.get("/", (req, res) => {
  res.json({
    name: "山区养老管家上门服务管理系统",
    version: "1.0.0",
    description: "养老管家上门服务后端管理系统",
    endpoints: {
      基础数据: {
        "GET /api/villages": "村落列表",
        "POST /api/villages": "新增村落",
        "GET /api/service-items": "服务项目列表",
        "GET /api/attention-levels": "关注等级配置",
        "GET /api/stewards": "管家列表",
        "POST /api/stewards": "新增管家",
        "GET /api/doctors": "村医列表",
        "POST /api/doctors": "新增村医",
      },
      老人档案: {
        "GET /api/elders":
          "老人列表（支持 village_id, is_living_alone, attention_level, is_disabled, keyword 筛选）",
        "GET /api/elders/:id": "老人详情",
        "POST /api/elders": "新建老人档案（自动计算关注等级）",
        "PUT /api/elders/:id": "更新老人档案（自动更新关注等级）",
        "DELETE /api/elders/:id": "删除老人档案",
        "GET /api/elders/:id/visit-history": "老人上门历史",
      },
      上门计划: {
        "GET /api/plans": "上门计划列表",
        "GET /api/plans/weeks": "有计划的周列表",
        "GET /api/plans/:id": "上门计划详情",
        "POST /api/plans": "创建单个上门计划",
        "POST /api/plans/batch-weekly": "按周批量排期（自动按关注等级排频次）",
        "PUT /api/plans/:id": "修改上门计划",
        "POST /api/plans/:id/cancel": "取消上门计划",
      },
      服务记录: {
        "GET /api/records": "服务记录列表",
        "GET /api/records/:id": "服务记录详情",
        "POST /api/records": "创建服务记录（自动识别异常、生成跟进、状态流转）",
        "PUT /api/records/:id": "更新服务记录",
      },
      异常跟进: {
        "GET /api/followups": "跟进记录列表",
        "GET /api/followups/stats": "跟进统计概览",
        "GET /api/followups/:id": "跟进详情",
        "POST /api/followups": "新建跟进提醒",
        "PUT /api/followups/:id/assign": "指派给管家/村医",
        "PUT /api/followups/:id/start": "开始处理",
        "PUT /api/followups/:id/resolve": "结案",
        "PUT /api/followups/:id/close": "关闭",
      },
      代购服务: {
        "GET /api/errands":
          "代购单列表（支持 elder_id, steward_id, village_id, status, submitted_by, plan_id, visit_record_id 筛选）",
        "GET /api/errands/:id": "代购单详情（含明细）",
        "POST /api/errands": "提交代购清单",
        "PUT /api/errands/:id/accept": "管家接单",
        "PUT /api/errands/:id/start-purchase": "开始采购",
        "PUT /api/errands/:id/fulfill": "采购回填（实付金额、是否买齐）",
        "PUT /api/errands/:id/cancel": "取消代购",
        "PUT /api/errands/:id/link-visit": "关联上门计划/服务记录",
        "GET /api/errands/:id/items": "代购明细列表",
        "GET /api/elders/:id/errand-account": "老人代购账户",
        "GET /api/elders/:id/errand-orders": "老人代购单列表（含累计花费）",
        "GET /api/elders/:id/errand-account-logs": "老人代购账户流水",
        "POST /api/elders/:id/errand-payment": "家属代付/还款",
      },
      统计报表: {
        "GET /api/stats/overview": "系统总览统计",
        "GET /api/stats/villages": "按村落统计（覆盖率、频次、异常处理率）",
        "GET /api/stats/villages/:id": "单村落详细统计",
        "GET /api/stats/stewards": "管家工作量统计",
        "GET /api/stats/errands": "代购统计（支持 village_id 按村落明细）",
      },
    },
    task_status_flow:
      "已排期(scheduled) → 已上门(visited) → 有异常待跟进(abnormal_pending) → 已跟进(followed_up) / 已取消(cancelled)",
  });
});

app.use("/api", require("./routes/base"));
app.use("/api/elders", require("./routes/elders"));
app.use("/api/plans", require("./routes/plans"));
app.use("/api/records", require("./routes/records"));
app.use("/api/followups", require("./routes/followups"));
app.use("/api/errands", require("./routes/errands"));
app.use("/api/stats", require("./routes/stats"));

app.use((req, res) => {
  res.status(404).json({ code: 404, message: "接口不存在" });
});

app.use((err, req, res, next) => {
  console.error(err);
  res
    .status(500)
    .json({ code: 500, message: "服务器错误", error: err.message });
});

app.listen(PORT, () => {
  console.log(`\n==================================================`);
  console.log(`  山区养老管家上门服务管理系统已启动`);
  console.log(`  服务地址: http://localhost:${PORT}`);
  console.log(`  接口文档: http://localhost:${PORT}/`);
  console.log(`==================================================\n`);
});
