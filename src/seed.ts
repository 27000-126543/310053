import { initDatabase, closeDatabase, runRun, runGet, runAll } from './database';
import { initializeModels } from './models';
import { v4 as uuidv4 } from 'uuid';

async function seed() {
  await initDatabase();
  initializeModels();

  const campus1 = uuidv4();
  const campus2 = uuidv4();
  const campus3 = uuidv4();

  runRun(`INSERT INTO campuses (id, name, address, longitude, latitude, phone) VALUES (?, ?, ?, ?, ?, ?)`,
    [campus1, '总院', '北京市东城区帅府园1号', 116.418, 39.917, '010-69156699']);
  runRun(`INSERT INTO campuses (id, name, address, longitude, latitude, phone) VALUES (?, ?, ?, ?, ?, ?)`,
    [campus2, '西院区', '北京市西城区大木仓胡同41号', 116.356, 39.912, '010-69156688']);
  runRun(`INSERT INTO campuses (id, name, address, longitude, latitude, phone) VALUES (?, ?, ?, ?, ?, ?)`,
    [campus3, '东院区', '北京市朝阳区雅宝路1号', 116.448, 39.922, '010-69156677']);

  const deptData = [
    { name: '心内科', category: '内科' },
    { name: '呼吸内科', category: '内科' },
    { name: '神经内科', category: '内科' },
    { name: '消化内科', category: '内科' },
    { name: '骨科', category: '外科' },
    { name: '普外科', category: '外科' },
    { name: '神经外科', category: '外科' },
    { name: '心外科', category: '外科' },
    { name: '肿瘤科', category: '专科' },
    { name: '影像科', category: '医技' },
    { name: '放射科', category: '医技' },
  ];

  const allDepts: any[] = [];
  for (const campusId of [campus1, campus2, campus3]) {
    for (const dept of deptData) {
      const id = uuidv4();
      allDepts.push({ id, campusId, name: dept.name, category: dept.category });
      runRun(`INSERT INTO departments (id, campus_id, name, category) VALUES (?, ?, ?, ?)`,
        [id, campusId, dept.name, dept.category]);
    }
  }

  const doctorData = [
    { name: '张明华', title: '主任医师', specialties: ['冠心病', '高血压', '心律失常'], deptMatch: '心内科' },
    { name: '李建国', title: '主任医师', specialties: ['肺癌', '肺炎', '慢阻肺'], deptMatch: '呼吸内科' },
    { name: '王秀兰', title: '副主任医师', specialties: ['脑血管病', '癫痫', '帕金森'], deptMatch: '神经内科' },
    { name: '赵德明', title: '副主任医师', specialties: ['消化道出血', '胃炎', '肝病'], deptMatch: '消化内科' },
    { name: '陈志强', title: '主任医师', specialties: ['骨折', '关节置换', '脊柱疾病'], deptMatch: '骨科' },
    { name: '刘芳', title: '主治医师', specialties: ['甲状腺', '乳腺', '腹腔镜'], deptMatch: '普外科' },
    { name: '周伟', title: '主任医师', specialties: ['脑肿瘤', '脑血管病', '脊髓疾病'], deptMatch: '神经外科' },
    { name: '吴敏', title: '副主任医师', specialties: ['先天性心脏病', '瓣膜病', '冠脉搭桥'], deptMatch: '心外科' },
    { name: '孙丽', title: '主任医师', specialties: ['肺癌', '乳腺癌', '胃肠肿瘤'], deptMatch: '肿瘤科' },
    { name: '杨帆', title: '主治医师', specialties: ['CT诊断', 'MRI诊断', '介入放射'], deptMatch: '影像科' },
    { name: '黄磊', title: '副主任医师', specialties: ['X线诊断', 'CT诊断', '超声'], deptMatch: '放射科' },
    { name: '郑慧', title: '主治医师', specialties: ['冠心病', '高血压'], deptMatch: '心内科' },
    { name: '林涛', title: '副主任医师', specialties: ['肺炎', '哮喘', '肺结核'], deptMatch: '呼吸内科' },
    { name: '何静', title: '主治医师', specialties: ['脑血管病', '头晕', '头痛'], deptMatch: '神经内科' },
  ];

  const doctors: any[] = [];
  for (let i = 0; i < doctorData.length; i++) {
    const dd = doctorData[i];
    const targetDept = allDepts.find(d => d.name === dd.deptMatch);
    const dept = targetDept || allDepts[i % allDepts.length];
    const id = uuidv4();
    doctors.push({
      id,
      name: dd.name,
      departmentId: dept.id,
      campusId: dept.campusId,
      title: dd.title,
      specialties: JSON.stringify(dd.specialties),
    });

    runRun(`INSERT INTO doctors (id, name, department_id, campus_id, title, specialties, phone) VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [id, dd.name, dept.id, dept.campusId, dd.title, JSON.stringify(dd.specialties), `138${String(i).padStart(8, '0')}`]);
  }

  const today = new Date().toISOString().split('T')[0];
  const tomorrow = new Date(Date.now() + 86400000).toISOString().split('T')[0];

  for (const doctor of doctors) {
    for (const date of [today, tomorrow]) {
      const scheduleId = uuidv4();
      const startHour = 8 + Math.floor(Math.random() * 2);
      runRun(`
        INSERT INTO doctor_schedules (id, doctor_id, campus_id, department_id, schedule_date, start_time, end_time, max_patients, current_patients, status)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [scheduleId, doctor.id, doctor.campusId, doctor.departmentId, date,
        `${String(startHour).padStart(2, '0')}:00`,
        `${String(startHour + 4).padStart(2, '0')}:00`,
        20, Math.floor(Math.random() * 15), 'available']);
    }
  }

  const patients: { id: string; name: string }[] = [];
  const patientNames = ['王建国', '李淑芬', '张伟', '刘芳', '陈明', '赵丽华', '周杰', '吴秀英', '孙强', '杨梅'];
  for (let i = 0; i < patientNames.length; i++) {
    const id = uuidv4();
    patients.push({ id, name: patientNames[i] });
    runRun(`
      INSERT INTO patients (id, name, gender, birth_date, phone, longitude, latitude, address, medical_history, allergy_info)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [id, patientNames[i], i % 2 === 0 ? '男' : '女', `19${50 + i}-0${(i % 9) + 1}-15`,
      `139${String(i).padStart(8, '0')}`,
      116.38 + Math.random() * 0.1, 39.9 + Math.random() * 0.05,
      `北京市某区某街道${i + 1}号`, '高血压', '青霉素']);
  }

  const equipmentTypes = ['CT', 'MRI', 'X光', '超声', 'PET-CT', 'DR'];
  for (const campusId of [campus1, campus2, campus3]) {
    for (const eqType of equipmentTypes) {
      const eqId = uuidv4();
      const dept = allDepts.find(d => d.campusId === campusId && (d.name === '影像科' || d.name === '放射科'));
      runRun(`INSERT INTO equipment (id, campus_id, department_id, name, equipment_type, status) VALUES (?, ?, ?, ?, ?, ?)`,
        [eqId, campusId, dept?.id || '', `${eqType}设备`, eqType, 'normal']);
    }
  }

  const medications: { id: string; name: string }[] = [];
  const medicationData = [
    { name: '阿莫西林胶囊', category: '抗生素', specification: '0.5g*24粒', unit: '盒' },
    { name: '硝苯地平控释片', category: '降压药', specification: '30mg*7片', unit: '盒' },
    { name: '阿托伐他汀钙片', category: '降脂药', specification: '20mg*7片', unit: '盒' },
    { name: '二甲双胍缓释片', category: '降糖药', specification: '0.5g*30片', unit: '盒' },
    { name: '奥美拉唑肠溶胶囊', category: '胃药', specification: '20mg*14粒', unit: '盒' },
    { name: '布洛芬缓释胶囊', category: '止痛药', specification: '0.3g*20粒', unit: '盒' },
    { name: '氯雷他定片', category: '抗过敏', specification: '10mg*6片', unit: '盒' },
    { name: '头孢克洛缓释片', category: '抗生素', specification: '0.375g*6片', unit: '盒' },
  ];

  for (const md of medicationData) {
    const id = uuidv4();
    medications.push({ id, name: md.name });
    runRun(`INSERT INTO medications (id, name, category, specification, unit) VALUES (?, ?, ?, ?, ?)`,
      [id, md.name, md.category, md.specification, md.unit]);
  }

  for (const campusId of [campus1, campus2, campus3]) {
    const campusName = campusId === campus1 ? '总院' : campusId === campus2 ? '西院区' : '东院区';
    const pharmId = uuidv4();
    runRun(`INSERT INTO pharmacies (id, campus_id, name, address, longitude, latitude, is_external, phone) VALUES (?, ?, ?, ?, ?, ?, 0, ?)`,
      [pharmId, campusId, `${campusName}药房`, `${campusName}院内`, 116.4 + Math.random() * 0.05, 39.91 + Math.random() * 0.02, `010-6915${1000 + Math.floor(Math.random() * 9000)}`]);

    for (const med of medications) {
      const invId = uuidv4();
      const stock = Math.floor(Math.random() * 200) + 5;
      runRun(`INSERT INTO pharmacy_inventory (id, pharmacy_id, medication_id, stock_quantity, warning_quantity, price, last_updated) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [invId, pharmId, med.id, stock, 10, Math.round((Math.random() * 50 + 10) * 100) / 100, new Date().toISOString()]);
    }
  }

  const externalPharmacies = [
    { name: '国大药房', address: '东城区王府井大街1号', lng: 116.417, lat: 39.918 },
    { name: '同仁堂药店', address: '西城区宣武门外大街5号', lng: 116.373, lat: 39.898 },
    { name: '大参林药房', address: '朝阳区建国门外大街10号', lng: 116.455, lat: 39.908 },
  ];

  for (const ep of externalPharmacies) {
    const pharmId = uuidv4();
    runRun(`INSERT INTO pharmacies (id, campus_id, name, address, longitude, latitude, is_external, phone) VALUES (?, ?, ?, ?, ?, ?, 1, ?)`,
      [pharmId, null, ep.name, ep.address, ep.lng, ep.lat, '010-12345678']);

    for (const med of medications) {
      const invId = uuidv4();
      const stock = Math.floor(Math.random() * 100) + 20;
      runRun(`INSERT INTO pharmacy_inventory (id, pharmacy_id, medication_id, stock_quantity, warning_quantity, price, last_updated) VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [invId, pharmId, med.id, stock, 10, Math.round((Math.random() * 60 + 15) * 100) / 100, new Date().toISOString()]);
    }
  }

  console.log('✅ 种子数据已成功导入！');
  console.log(`   院区: 3个`);
  console.log(`   科室: ${allDepts.length}个`);
  console.log(`   医生: ${doctors.length}位`);
  console.log(`   患者: ${patients.length}位`);
  console.log(`   药品: ${medications.length}种`);

  closeDatabase();
}

seed().catch(err => {
  console.error('种子数据导入失败:', err);
  process.exit(1);
});
