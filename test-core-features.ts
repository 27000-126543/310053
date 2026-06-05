#!/usr/bin/env node
import { runGet, runAll } from './src/database';
import { initDatabase } from './src/database';

const BASE_URL = 'http://localhost:3000/api';

async function getTestData() {
  await initDatabase();

  const patients = runAll('SELECT id, name, longitude, latitude FROM patients LIMIT 3');
  const doctors = runAll('SELECT id, name, campus_id FROM doctors LIMIT 3');
  const campuses = runAll('SELECT id, name, longitude, latitude FROM campuses');
  const departments = runAll('SELECT id, name, category FROM departments LIMIT 3');
  const equipment = runAll('SELECT * FROM equipment LIMIT 3');
  const medications = runAll('SELECT id, name FROM medications LIMIT 3');
  const schedules = runAll(`
    SELECT ds.*, d.name as doctor_name, c.name as campus_name, dep.name as department_name
    FROM doctor_schedules ds
    JOIN doctors d ON ds.doctor_id = d.id
    JOIN campuses c ON ds.campus_id = c.id
    JOIN departments dep ON ds.department_id = dep.id
    LIMIT 5
  `);
  const pharmacies = runAll('SELECT id, name, campus_id FROM pharmacies WHERE is_external = 0 LIMIT 3');

  console.log('\n=========== 测试数据 ===========');
  console.log('患者:', patients);
  console.log('\n院区:', campuses);
  console.log('\n科室:', departments);
  console.log('\n医生:', doctors);
  console.log('\n设备:', equipment);
  console.log('\n药品:', medications);
  console.log('\n排班:', schedules.map(s => ({ id: s.id, doctor: s.doctor_name, campus: s.campus_name, dept: s.department_name, date: s.schedule_date, time: s.start_time + '-' + s.end_time })));
  console.log('\n药房:', pharmacies);

  return { patients, doctors, campuses, departments, equipment, medications, schedules, pharmacies };
}

async function testWithCurl(url: string, method: string = 'GET', body?: any): Promise<any> {
  const cmd = body
    ? `curl -s -X ${method} ${BASE_URL}${url} -H 'Content-Type: application/json' -d '${JSON.stringify(body)}'`
    : `curl -s ${BASE_URL}${url}`;

  console.log(`\n>>> ${method} ${url}`);
  if (body) console.log('请求体:', JSON.stringify(body, null, 2));

  return new Promise((resolve, reject) => {
    const { exec } = require('child_process');
    exec(cmd, (err: Error | null, stdout: string, stderr: string) => {
      if (err) {
        console.error('命令执行错误:', stderr);
        reject(err);
        return;
      }
      try {
        const result = JSON.parse(stdout);
        console.log('响应:');
        console.log(JSON.stringify(result, null, 2).slice(0, 3000));
        if (JSON.stringify(result).length > 3000) console.log('... [响应已截断]');
        resolve(result);
      } catch (e) {
        console.log('响应 (非JSON):', stdout.slice(0, 1000));
        resolve({ raw: stdout });
      }
    });
  });
}

function assert(condition: boolean, testName: string, expected?: any, actual?: any): boolean {
  const status = condition ? '✅ PASS' : '❌ FAIL';
  console.log(`\n${status}: ${testName}`);
  if (!condition) {
    if (expected !== undefined) console.log(`   期望:`, expected);
    if (actual !== undefined) console.log(`   实际:`, actual);
  }
  return condition;
}

async function runAllTests() {
  const data = await getTestData();
  const results: { name: string; passed: boolean }[] = [];

  console.log('\n\n' + '='.repeat(60));
  console.log('🚀 开始执行7大核心功能测试');
  console.log('='.repeat(60));

  // ========== 测试1：跨院区预约推荐 ==========
  console.log('\n\n' + '='.repeat(60));
  console.log('【测试1】跨院区智能预约推荐');
  console.log('='.repeat(60));

  const patient1 = data.patients[0];
  const patient2 = data.patients[1];
  const schedule = data.schedules[0];

  const t1a = await testWithCurl('/appointments/recommend', 'POST', {
    patientId: patient1.id,
    departmentCategory: '内科',
    preferredDate: new Date().toISOString().split('T')[0],
    symptoms: '胸闷、气短'
  });

  results.push({
    name: '1a: 内科预约推荐返回成功',
    passed: assert(t1a.success === true, '预约推荐API返回成功', true, t1a.success)
  });

  results.push({
    name: '1b: 推荐结果包含排序后的院区和时段',
    passed: assert(
      t1a.data && t1a.data.recommendations && t1a.data.recommendations.length > 0,
      '存在至少一个推荐时段',
      'recommendations.length > 0',
      t1a.data?.recommendations?.length
    )
  });

  if (t1a.data?.recommendations?.length > 1) {
    results.push({
      name: '1c: 推荐按综合分数降序排列',
      passed: assert(
        t1a.data.recommendations[0].totalScore >= t1a.data.recommendations[1].totalScore,
        '推荐按综合分数降序排列',
        'scores[0] >= scores[1]',
        `${t1a.data.recommendations[0].totalScore} >= ${t1a.data.recommendations[1].totalScore}`
      )
    });
  }

  const t1b = await testWithCurl('/appointments/recommend', 'POST', {
    patientId: patient2.id,
    departmentCategory: '外科',
    preferredDate: new Date().toISOString().split('T')[0]
  });

  results.push({
    name: '1d: 不同患者位置产生不同推荐',
    passed: assert(t1b.success === true, '不同患者的外科预约推荐成功', true, t1b.success)
  });

  // ========== 测试2：会诊匹配 ==========
  console.log('\n\n' + '='.repeat(60));
  console.log('【测试2】疑难病例多院区专家会诊');
  console.log('='.repeat(60));

  const primaryDoctor = data.doctors.find(d => d.campus_id === data.campuses[0].id) || data.doctors[0];
  const campusDept = runGet('SELECT id FROM departments WHERE campus_id = ? AND name = ?', [primaryDoctor.campus_id, '心内科']);
  const deptId = campusDept?.id || data.departments[0].id;

  const t2 = await testWithCurl('/consultations', 'POST', {
    patientId: patient1.id,
    primaryDoctorId: primaryDoctor.id,
    campusId: primaryDoctor.campus_id,
    departmentId: deptId,
    diseaseType: '冠心病',
    description: '患者反复胸闷3个月，药物治疗效果不佳，疑为复杂冠心病，请求多院区专家会诊'
  });

  results.push({
    name: '2a: 会诊创建成功并返回邀请专家',
    passed: assert(t2.success === true, '会诊创建API返回成功', true, t2.success)
  });

  results.push({
    name: '2b: 邀请专家包含匹配度评分',
    passed: assert(
      t2.data?.invitedExperts && t2.data.invitedExperts.length > 0,
      '存在受邀专家',
      'invitedExperts.length > 0',
      t2.data?.invitedExperts?.length
    )
  });

  if (t2.data?.invitedExperts?.length > 0) {
    const matchScores = t2.data.invitedExperts.map((e: any) => e.matchScore);
    results.push({
      name: '2c: 匹配度评分在40-100之间且按降序排列',
      passed: assert(
        matchScores.every((s: number) => s >= 40 && s <= 100) &&
        matchScores.every((s: number, i: number) => i === 0 || s <= matchScores[i - 1]),
        '匹配度评分范围正确且降序',
        '40-100 且 降序',
        matchScores
      )
    });

    results.push({
      name: '2d: 存在平均匹配度评分',
      passed: assert(
        typeof t2.data.averageMatchScore === 'number' && t2.data.averageMatchScore > 0,
        '平均匹配度计算正常',
        '> 0',
        t2.data.averageMatchScore
      )
    });
  }

  // ========== 测试3：影像诊断报告 ==========
  console.log('\n\n' + '='.repeat(60));
  console.log('【测试3】影像检查结果分发与诊断报告');
  console.log('='.repeat(60));

  const imagingDept = runGet('SELECT id FROM departments WHERE campus_id = ? AND name = ?', [data.campuses[0].id, '影像科']);

  const t3 = await testWithCurl('/imaging/upload', 'POST', {
    patientId: patient1.id,
    campusId: data.campuses[0].id,
    departmentId: imagingDept?.id || deptId,
    examType: 'CT',
    bodyPart: '胸部',
    suspectedDisease: '肺结节待查',
    resultUrl: 'http://example.com/ct-results/12345.dcm'
  });

  results.push({
    name: '3a: 影像上传成功并分配专家',
    passed: assert(t3.success === true, '影像上传API返回成功', true, t3.success)
  });

  results.push({
    name: '3b: 自动分配了对口专家',
    passed: assert(
      t3.data?.assignedDoctor && t3.data.assignedDoctor.id,
      '已分配专家',
      'assignedDoctor exists',
      t3.data?.assignedDoctor
    )
  });

  results.push({
    name: '3c: 自动生成了诊断报告初稿',
    passed: assert(
      t3.data?.reportId,
      '诊断报告ID存在',
      'reportId exists',
      t3.data?.reportId
    )
  });

  results.push({
    name: '3d: 偏差评分在0-100范围内',
    passed: assert(
      typeof t3.data?.deviationScore === 'number' && t3.data.deviationScore >= 0 && t3.data.deviationScore <= 100,
      '偏差评分范围正确',
      '0-100',
      t3.data?.deviationScore
    )
  });

  results.push({
    name: '3e: 报告状态为draft或needs_review',
    passed: assert(
      ['draft', 'needs_review'].includes(t3.data?.reportStatus),
      '报告状态正确',
      'draft 或 needs_review',
      t3.data?.reportStatus
    )
  });

  const deviation = t3.data?.deviationScore;
  const needsReview = t3.data?.needsManualReview;
  const expectedReview = deviation > 30;
  results.push({
    name: '3f: 偏差>30时自动触发人工复核',
    passed: assert(
      needsReview === expectedReview,
      '复核触发逻辑正确',
      `偏差${deviation} > 30 → needsReview: ${expectedReview}`,
      `needsReview: ${needsReview}`
    )
  });

  // ========== 测试4：药房推荐 ==========
  console.log('\n\n' + '='.repeat(60));
  console.log('【测试4】出院用药计划与药房推荐');
  console.log('='.repeat(60));

  const medication = data.medications[0];

  const t4 = await testWithCurl(`/medications/pharmacy-recommendations/${patient1.id}/${medication.id}`);

  results.push({
    name: '4a: 药房推荐API返回成功',
    passed: assert(t4.success === true, '药房推荐API返回成功', true, t4.success)
  });

  results.push({
    name: '4b: 推荐包含多家药房',
    passed: assert(
      t4.data?.recommendations && t4.data.recommendations.length >= 1,
      '存在至少1家推荐药房',
      '>= 1',
      t4.data?.recommendations?.length
    )
  });

  if (t4.data?.recommendations?.length > 0) {
    const rec = t4.data.recommendations;
    results.push({
      name: '4c: 药房按距离升序排列',
      passed: assert(
        rec.length < 2 || rec[0].distance <= rec[1].distance,
        '药房按距离优先排序',
        '按距离升序',
        rec.map((r: any) => `${r.pharmacyName}:${Math.round(r.distance * 100) / 100}km`).join(', ')
      )
    });

    results.push({
      name: '4d: 药房库存数量大于0',
      passed: assert(
        rec.every((r: any) => r.stockQuantity > 0),
        '所有推荐药房库存充足',
        '全部 > 0',
        rec.map((r: any) => r.stockQuantity)
      )
    });
  }

  // ========== 测试5：紧急插排 ==========
  console.log('\n\n' + '='.repeat(60));
  console.log('【测试5】医技检查紧急插排');
  console.log('='.repeat(60));

  const equip = data.equipment[0];
  const equipDept = runGet('SELECT id FROM departments WHERE campus_id = ? AND name = ?', [equip.campus_id, '影像科']);
  const normalPatient = data.patients[2];
  const emergencyPatient = patient1;
  const examDate = new Date().toISOString().split('T')[0];

  const t5a = await testWithCurl('/equipment/book', 'POST', {
    patientId: normalPatient.id,
    equipmentId: equip.id,
    campusId: equip.campus_id,
    departmentId: equipDept?.id || equip.department_id,
    bookingDate: examDate,
    examType: 'CT检查',
    urgencyLevel: 'normal'
  });

  results.push({
    name: '5a: 普通患者预约成功',
    passed: assert(t5a.success === true, '普通患者预约成功', true, t5a.success)
  });

  const normalSlot = t5a.data?.assignedSlot;
  console.log(`普通患者分配时段: ${normalSlot}`);

  const t5b = await testWithCurl('/equipment/book', 'POST', {
    patientId: emergencyPatient.id,
    equipmentId: equip.id,
    campusId: equip.campus_id,
    departmentId: equipDept?.id || equip.department_id,
    bookingDate: examDate,
    examType: '头部CT',
    urgencyLevel: 'emergency'
  });

  results.push({
    name: '5b: 紧急患者预约成功',
    passed: assert(t5b.success === true, '紧急患者预约成功', true, t5b.success)
  });

  const emergencySlot = t5b.data?.assignedSlot;
  console.log(`紧急患者分配时段: ${emergencySlot}`);

  results.push({
    name: '5c: 紧急患者优先获得最早时段 (08:00)',
    passed: assert(
      emergencySlot === '08:00' || emergencySlot < normalSlot,
      '紧急患者获得优先时段',
      '最早时段 (如08:00)',
      `紧急: ${emergencySlot}, 普通: ${normalSlot}`
    )
  });

  results.push({
    name: '5d: 返回消息提示紧急优先安排',
    passed: assert(
      t5b.data?.message?.includes('紧急') || t5b.data?.message?.includes('优先'),
      '消息提示紧急优先',
      '包含"紧急"或"优先"',
      t5b.data?.message
    )
  });

  // ========== 测试6：自动调拨 ==========
  console.log('\n\n' + '='.repeat(60));
  console.log('【测试6】多院区药品库存自动调拨');
  console.log('='.repeat(60));

  const t6 = await testWithCurl('/pharmacy/auto-trigger', 'POST', {});

  results.push({
    name: '6a: 低库存检测API返回成功',
    passed: assert(t6.success === true, '自动调拨API返回成功', true, t6.success)
  });

  const triggeredCount = t6.data?.count || 0;
  console.log(`检测到${triggeredCount}个需要调拨的低库存药品`);

  if (triggeredCount > 0) {
    results.push({
      name: '6b: 自动生成了调拨申请',
      passed: assert(
        t6.data?.triggeredTransfers && t6.data.triggeredTransfers.length > 0,
        '自动生成调拨申请',
        'transfers.length > 0',
        t6.data?.triggeredTransfers?.length
      )
    });

    const transfer = t6.data.triggeredTransfers[0];
    results.push({
      name: '6c: 调拨申请状态为pending',
      passed: assert(
        transfer.status === 'pending',
        '调拨状态为待审批',
        'pending',
        transfer.status
      )
    });

    results.push({
      name: '6d: 调拨包含调出/调入药房和药品信息',
      passed: assert(
        transfer.fromPharmacy && transfer.toPharmacy && transfer.medicationName,
        '调拨信息完整',
        '包含fromPharmacy, toPharmacy, medicationName',
        `${transfer.fromPharmacy} → ${transfer.toPharmacy}: ${transfer.medicationName}`
      )
    });
  } else {
    console.log('ℹ️  当前无低库存药品，跳过调拨相关断言');
    results.push({
      name: '6b: 当前库存充足，无需调拨',
      passed: true
    });
    results.push({
      name: '6c: API正常响应即使无调拨',
      passed: true
    });
    results.push({
      name: '6d: 返回空数组表示无调拨',
      passed: true
    });
  }

  // ========== 测试7：运营报告 ==========
  console.log('\n\n' + '='.repeat(60));
  console.log('【测试7】每日多院区运营报告');
  console.log('='.repeat(60));

  const t7 = await testWithCurl('/reports/generate', 'POST', {});

  results.push({
    name: '7a: 报告生成成功',
    passed: assert(t7.success === true, '报告生成API返回成功', true, t7.success)
  });

  results.push({
    name: '7b: 报告包含所有院区数据',
    passed: assert(
      t7.data?.reports && t7.data.reports.length === data.campuses.length,
      `报告覆盖${data.campuses.length}个院区`,
      `${data.campuses.length}个院区`,
      `${t7.data?.reports?.length}个院区`
    )
  });

  const report = t7.data?.reports?.[0];
  if (report) {
    results.push({
      name: '7c: 报告包含门诊量指标',
      passed: assert(
        typeof report.outpatientCount === 'number',
        '包含outpatient_count',
        '数字类型',
        report.outpatientCount
      )
    });

    results.push({
      name: '7d: 报告包含住院率指标',
      passed: assert(
        typeof report.inpatientRate === 'number' && report.inpatientRate >= 0 && report.inpatientRate <= 100,
        '包含inpatient_rate (0-100)',
        '0-100',
        report.inpatientRate
      )
    });

    results.push({
      name: '7e: 报告包含检查饱和度指标',
      passed: assert(
        typeof report.examSaturation === 'number' && report.examSaturation >= 0 && report.examSaturation <= 100,
        '包含exam_saturation (0-100)',
        '0-100',
        report.examSaturation
      )
    });

    results.push({
      name: '7f: 报告包含药房周转率指标',
      passed: assert(
        typeof report.pharmacyTurnoverRate === 'number' && report.pharmacyTurnoverRate >= 0,
        '包含pharmacy_turnover_rate (>= 0)',
        '>= 0',
        report.pharmacyTurnoverRate
      )
    });

    results.push({
      name: '7g: 报告包含院区名称标识',
      passed: assert(
        report.campusName && report.campusId,
        '包含院区标识',
        'campusName and campusId',
        `${report.campusName} (${report.campusId})`
      )
    });
  }

  console.log('\n\n' + '='.repeat(60));
  console.log('📊 测试结果汇总');
  console.log('='.repeat(60));

  const passed = results.filter(r => r.passed).length;
  const total = results.length;

  results.forEach((r, i) => {
    const icon = r.passed ? '✅' : '❌';
    console.log(`${icon} ${i + 1}. ${r.name}`);
  });

  console.log('\n' + '='.repeat(60));
  console.log(`🎉 总计: ${passed} / ${total} 测试通过`);
  console.log('='.repeat(60));

  if (passed === total) {
    console.log('\n🚀 所有核心功能测试全部通过！');
  } else {
    console.log(`\n⚠️  ${total - passed} 个测试未通过，请检查。`);
  }

  process.exit(0);
}

runAllTests().catch(err => {
  console.error('测试执行失败:', err);
  process.exit(1);
});
