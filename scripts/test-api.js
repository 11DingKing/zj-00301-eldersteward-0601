const http = require("http");

function apiCall(method, path, data = null) {
  return new Promise((resolve, reject) => {
    const options = {
      hostname: "localhost",
      port: 3000,
      path: path,
      method: method,
      headers: { "Content-Type": "application/json" },
    };
    const req = http.request(options, (res) => {
      let body = "";
      res.on("data", (chunk) => (body += chunk));
      res.on("end", () => {
        try {
          resolve({ status: res.statusCode, data: JSON.parse(body) });
        } catch (e) {
          resolve({ status: res.statusCode, raw: body });
        }
      });
    });
    req.on("error", reject);
    if (data) req.write(JSON.stringify(data));
    req.end();
  });
}

async function test() {
  console.log("========== 山区养老管家系统 API 测试 ==========\n");

  console.log("【1】村落列表:");
  let r = await apiCall("GET", "/api/villages");
  r.data.data.forEach((v) => {
    console.log(
      `  ${v.id}. ${v.name}${v.is_remote ? "(偏远)" : ""} - 距离${v.distance_km}km`,
    );
  });

  console.log("\n【2】独居老人（关注等级+频次）:");
  r = await apiCall("GET", "/api/elders?is_living_alone=true");
  r.data.data.slice(0, 6).forEach((e) => {
    console.log(
      `  ${e.id}. ${e.name} ${e.age}岁 - ${e.village_name} | Lv${e.attention_level}(${e.attention_level_name}) | ${e.required_visit_freq_text}`,
    );
  });

  console.log("\n【3】管家列表:");
  r = await apiCall("GET", "/api/stewards");
  r.data.data.forEach((s) => {
    console.log(`  ${s.id}. ${s.name} - ${s.village_name} - ${s.phone}`);
  });

  console.log("\n【4】服务项目:");
  r = await apiCall("GET", "/api/service-items");
  console.log("  " + r.data.data.map((s) => s.name).join("、"));

  console.log("\n【5】上门计划（本周前8条）:");
  r = await apiCall("GET", "/api/plans");
  r.data.data.slice(0, 8).forEach((p) => {
    console.log(
      `  ${p.id}. ${p.plan_date} ${p.time_slot} | ${p.elder_name}@${p.village_name} | ${p.steward_name} | [${p.status_text}]`,
    );
    console.log(`     服务: ${p.scheduled_services}`);
  });

  console.log("\n【6】系统总览统计:");
  r = await apiCall("GET", "/api/stats/overview");
  const d = r.data.data;
  console.log(`  周期: ${d.period.start_date} ~ ${d.period.end_date}`);
  console.log(
    `  老人总数: ${d.elders.total} (独居${d.elders.living_alone}/失能${d.elders.disabled}/高龄${d.elders.advanced_age})`,
  );
  console.log(
    `  等级分布: ${d.elders.level_breakdown.map((l) => l.name + l.count).join(" ")}`,
  );
  console.log(
    `  上门: 计划${d.visits.total_plans}/完成${d.visits.visited_plans}/完成率${d.visits.visit_rate}%`,
  );
  console.log(
    `  异常: 记录${d.visits.total_records}/异常${d.visits.abnormal_records}(${d.visits.abnormal_rate}%)`,
  );
  console.log(
    `  跟进: 总数${d.followups.total}/已解决${d.followups.resolved}/${d.followups.resolution_rate}% 待处理${d.followups.pending}`,
  );

  console.log("\n【7】按村落统计（覆盖率、频次、异常处理率）:");
  r = await apiCall("GET", "/api/stats/villages");
  console.log(
    "  村落        老人  独居  覆盖率  上门率  独居频次  计划  完成率  异常率  跟进解决率",
  );
  console.log("  " + "-".repeat(90));
  r.data.data.forEach((v) => {
    console.log(
      `  ${v.name.padEnd(10)} ${String(v.total_elders).padStart(3)}  ${String(v.alone_elders).padStart(3)}  ${String(v.coverage_rate).padStart(5)}% ${String(v.visit_coverage_rate).padStart(5)}% ${String(v.alone_visit_freq).padStart(6)}次 ${String(v.total_plans).padStart(3)} ${String(v.completion_rate).padStart(5)}% ${String(v.abnormal_rate).padStart(5)}% ${String(v.followup_resolution_rate).padStart(6)}%`,
    );
  });

  console.log("\n【8】演示：为第1条scheduled计划创建服务记录（含血压异常）:");
  r = await apiCall("GET", "/api/plans?status=scheduled");
  if (r.data.data.length > 0) {
    const plan = r.data.data[0];
    console.log(
      `  选择计划 #${plan.id}: ${plan.elder_name} @ ${plan.plan_date}`,
    );
    const recordPayload = {
      plan_id: plan.id,
      elder_id: plan.elder_id,
      steward_id: plan.steward_id,
      blood_pressure_systolic: 165,
      blood_pressure_diastolic: 98,
      heart_rate: 82,
      body_condition: "反映有点头晕",
      services_performed: "血压测量,理发,剪指甲,陪聊",
      purchase_items: "代买降压药1盒,鸡蛋5斤",
      notes: "老人精神状态一般，按时服药",
    };
    const rr = await apiCall("POST", "/api/records", recordPayload);
    console.log(`  创建结果: ${rr.data.message || "成功"}`);
    console.log(`  记录ID: ${rr.data.data.record_id}`);
    console.log(`  异常检测: ${rr.data.data.has_abnormal ? "是!" : "否"}`);
    console.log(`  异常描述: ${rr.data.data.abnormal_description || "-"}`);
    console.log(`  计划状态流转为: ${rr.data.data.plan_status}`);
    console.log(`  自动生成跟进ID: ${rr.data.data.followup_id || "-"}`);

    if (rr.data.data.followup_id) {
      console.log("\n【9】查看跟进记录详情:");
      const fr = await apiCall(
        "GET",
        `/api/followups/${rr.data.data.followup_id}`,
      );
      const f = fr.data.data;
      console.log(`  跟进#${f.id}: ${f.abnormal_type} - ${f.description}`);
      console.log(
        `  优先级: ${f.priority_text} | 状态: ${f.status_text} | 截止: ${f.due_date}`,
      );
      console.log(
        `  指派: ${f.assigned_to_type_text} ${f.assignee_name} (${f.assignee_phone})`,
      );
      console.log(
        `  老人: ${f.elder_name} ${f.elder_age}岁 ${f.elder_address}`,
      );

      console.log("\n【10】跟进流程演示：开始处理→结案:");
      await apiCall("PUT", `/api/followups/${f.id}/start`);
      console.log("  开始处理...");
      const resolveR = await apiCall("PUT", `/api/followups/${f.id}/resolve`, {
        follow_up_result:
          "已联系村医上门复查，血压降至140/88，嘱按时服药，下周继续观察。",
      });
      console.log(`  结案: ${resolveR.data.message}`);

      console.log("\n【11】检查最终计划状态（应为followed_up/已跟进）:");
      const pr = await apiCall("GET", `/api/plans/${plan.id}`);
      console.log(`  计划#${plan.id} 状态: [${pr.data.data.status_text}]`);
    }
  }

  console.log("\n【12】查看待处理跟进（应为0，刚才的已结案）:");
  r = await apiCall("GET", "/api/followups/stats");
  const s = r.data.data;
  console.log(
    `  总计:${s.total} 待处理:${s.pending} 处理中:${s.in_progress} 已解决:${s.resolved} 紧急待办:${s.urgent_pending} 逾期:${s.overdue}`,
  );

  console.log("\n【13】管家工作量统计:");
  r = await apiCall("GET", "/api/stats/stewards");
  r.data.data.forEach((s) => {
    console.log(
      `  ${s.name}(${s.village_name}): 服务${s.served_elders}位老人 | 计划${s.total_assigned}/完成${s.completed_visits}(${s.completion_rate}%) | 记录${s.records_count} 异常${s.abnormal_count}`,
    );
  });

  console.log("\n========== 测试完成 ==========");
}

test().catch(console.error);
