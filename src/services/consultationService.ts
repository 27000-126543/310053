import { runGet, runAll, runRun, runTransaction } from '../database';
import { v4 as uuidv4 } from 'uuid';
import { pushNotification } from './notificationService';

interface CreateConsultationRequest {
  patientId: string;
  primaryDoctorId: string;
  campusId: string;
  departmentId: string;
  diseaseType: string;
  description: string;
}

function calculateMatchScore(doctor: any, diseaseType: string, scheduleDate: string): number {
  let score = 0;

  if (doctor.specialties) {
    const specialties: string[] = JSON.parse(doctor.specialties);
    if (specialties.some(s => diseaseType.includes(s) || s.includes(diseaseType))) {
      score += 50;
    }
  }

  const schedules = runAll(
    "SELECT * FROM doctor_schedules WHERE doctor_id = ? AND schedule_date = ? AND status = 'available'",
    [doctor.id, scheduleDate]
  );
  if (schedules.length > 0) score += 30;

  if (doctor.title === '主任医师') score += 20;
  else if (doctor.title === '副主任医师') score += 15;
  else if (doctor.title === '主治医师') score += 10;

  return Math.min(score, 100);
}

export function createConsultation(req: CreateConsultationRequest): any {
  const patient = runGet('SELECT * FROM patients WHERE id = ?', [req.patientId]);
  if (!patient) throw new Error('患者不存在');

  const primaryDoctor = runGet('SELECT * FROM doctors WHERE id = ?', [req.primaryDoctorId]);
  if (!primaryDoctor) throw new Error('主治医生不存在');

  const consultationId = uuidv4();
  const now = new Date().toISOString();

  const allDoctors = runAll(`
    SELECT d.*, dep.name as department_name, c.name as campus_name
    FROM doctors d
    JOIN departments dep ON d.department_id = dep.id
    JOIN campuses c ON d.campus_id = c.id
    WHERE d.id != ?
  `, [req.primaryDoctorId]) as any[];

  const matchedDoctors = allDoctors
    .map(d => ({
      ...d,
      matchScore: calculateMatchScore(d, req.diseaseType, new Date().toISOString().split('T')[0]),
    }))
    .filter(d => d.matchScore >= 40)
    .sort((a, b) => b.matchScore - a.matchScore)
    .slice(0, 5);

  const avgMatchScore = matchedDoctors.length > 0
    ? matchedDoctors.reduce((sum, d) => sum + d.matchScore, 0) / matchedDoctors.length
    : 0;

  const scheduledTime = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();

  runTransaction(() => {
    runRun(`
      INSERT INTO consultations (id, patient_id, primary_doctor_id, campus_id, department_id, disease_type, description, status, scheduled_time, location, match_score, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)
    `, [consultationId, req.patientId, req.primaryDoctorId, req.campusId, req.departmentId,
      req.diseaseType, req.description, scheduledTime, '待定', avgMatchScore, now]);

    for (const doc of matchedDoctors) {
      const memberId = uuidv4();
      runRun(`
        INSERT INTO consultation_members (id, consultation_id, doctor_id, match_score, response_status, created_at)
        VALUES (?, ?, ?, ?, 'pending', ?)
      `, [memberId, consultationId, doc.id, doc.matchScore, now]);
    }
  });

  for (const doc of matchedDoctors) {
    pushNotification({
      recipientType: 'doctor',
      recipientId: doc.id,
      title: '多院区专家会诊邀请',
      content: `${req.diseaseType}疑难病例会诊邀请，匹配度${doc.matchScore}分，会诊时间${scheduledTime}，请确认参与`,
      notificationType: 'consultation_invite',
      relatedId: consultationId,
    });
  }

  pushNotification({
    recipientType: 'patient',
    recipientId: req.patientId,
    title: '会诊安排通知',
    content: `您的疑难病例已触发多院区专家会诊，已邀请${matchedDoctors.length}位专家，预计会诊时间${scheduledTime}`,
    notificationType: 'consultation_notify',
    relatedId: consultationId,
  });

  return {
    consultationId,
    invitedExperts: matchedDoctors.map(d => ({
      doctorId: d.id,
      doctorName: d.name,
      title: d.title,
      campusName: d.campus_name,
      departmentName: d.department_name,
      matchScore: d.matchScore,
    })),
    scheduledTime,
    averageMatchScore: Math.round(avgMatchScore * 100) / 100,
  };
}

export function respondToConsultationInvitation(memberId: string, accept: boolean): any {
  const member = runGet('SELECT * FROM consultation_members WHERE id = ?', [memberId]);
  if (!member) throw new Error('会诊邀请不存在');

  const newStatus = accept ? 'accepted' : 'declined';
  runRun('UPDATE consultation_members SET response_status = ? WHERE id = ?', [newStatus, memberId]);

  const consultation = runGet('SELECT * FROM consultations WHERE id = ?', [member.consultation_id]);
  const doctor = runGet('SELECT * FROM doctors WHERE id = ?', [member.doctor_id]);

  if (accept) {
    pushNotification({
      recipientType: 'doctor',
      recipientId: consultation.primary_doctor_id,
      title: '专家确认参与会诊',
      content: `${doctor.name}已确认参与会诊`,
      notificationType: 'consultation_response',
      relatedId: consultation.id,
    });
  }

  const allMembers = runAll('SELECT * FROM consultation_members WHERE consultation_id = ?', [consultation.id]) as any[];
  const acceptedCount = allMembers.filter(m => m.response_status === 'accepted').length;
  const pendingCount = allMembers.filter(m => m.response_status === 'pending').length;

  if (pendingCount === 0 && acceptedCount > 0) {
    runRun("UPDATE consultations SET status = 'scheduled' WHERE id = ?", [consultation.id]);

    const timeStr = consultation.scheduled_time;

    pushNotification({
      recipientType: 'patient',
      recipientId: consultation.patient_id,
      title: '会诊安排确认',
      content: `会诊已安排，${acceptedCount}位专家确认参与，时间：${timeStr}`,
      notificationType: 'consultation_confirmed',
      relatedId: consultation.id,
    });

    for (const am of allMembers.filter(m => m.response_status === 'accepted')) {
      pushNotification({
        recipientType: 'doctor',
        recipientId: am.doctor_id,
        title: '会诊安排确认',
        content: `会诊已确认安排，时间：${timeStr}，请准时参加`,
        notificationType: 'consultation_confirmed',
        relatedId: consultation.id,
      });
    }
  }

  return { success: true, status: newStatus };
}

export function getConsultationDetail(consultationId: string): any {
  const consultation = runGet(`
    SELECT con.*, p.name as patient_name, d.name as primary_doctor_name,
           dep.name as department_name, c.name as campus_name
    FROM consultations con
    JOIN patients p ON con.patient_id = p.id
    JOIN doctors d ON con.primary_doctor_id = d.id
    JOIN departments dep ON con.department_id = dep.id
    JOIN campuses c ON con.campus_id = c.id
    WHERE con.id = ?
  `, [consultationId]);

  if (!consultation) throw new Error('会诊不存在');

  const members = runAll(`
    SELECT cm.*, doc.name as doctor_name, doc.title, doc.specialties,
           dep.name as department_name, cam.name as campus_name
    FROM consultation_members cm
    JOIN doctors doc ON cm.doctor_id = doc.id
    JOIN departments dep ON doc.department_id = dep.id
    JOIN campuses cam ON doc.campus_id = cam.id
    WHERE cm.consultation_id = ?
    ORDER BY cm.match_score DESC
  `, [consultationId]);

  return { consultation, members };
}

export function getDoctorConsultations(doctorId: string): any[] {
  return runAll(`
    SELECT con.*, p.name as patient_name
    FROM consultations con
    JOIN consultation_members cm ON con.id = cm.consultation_id
    JOIN patients p ON con.patient_id = p.id
    WHERE cm.doctor_id = ?
    ORDER BY con.created_at DESC
  `, [doctorId]);
}

export function updateConsultationResult(consultationId: string, result: string, treatmentPlan: string): any {
  const consultation = runGet('SELECT * FROM consultations WHERE id = ?', [consultationId]);
  if (!consultation) throw new Error('会诊不存在');

  runRun("UPDATE consultations SET status = 'completed' WHERE id = ?", [consultationId]);

  pushNotification({
    recipientType: 'patient',
    recipientId: consultation.patient_id,
    title: '会诊结果通知',
    content: '您的会诊已完成，请查看会诊结果及治疗方案',
    notificationType: 'consultation_result',
    relatedId: consultationId,
  });

  return { success: true, message: '会诊结果已更新' };
}
