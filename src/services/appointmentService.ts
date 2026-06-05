import { runGet, runAll, runRun, runTransaction } from '../database';
import { v4 as uuidv4 } from 'uuid';
import { pushNotification } from './notificationService';

interface RecommendRequest {
  patientId: string;
  departmentCategory: string;
  preferredDate: string;
  symptoms?: string;
}

interface SlotCandidate {
  campusId: string;
  campusName: string;
  departmentId: string;
  departmentName: string;
  doctorId: string;
  doctorName: string;
  scheduleId: string;
  date: string;
  startTime: string;
  endTime: string;
  remainingSlots: number;
  distanceScore: number;
  availabilityScore: number;
  totalScore: number;
}

function haversineDistance(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) *
    Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function recommendBestSlot(req: RecommendRequest): { recommendations: SlotCandidate[]; message?: string } {
  const patient = runGet('SELECT * FROM patients WHERE id = ?', [req.patientId]);
  if (!patient) throw new Error('患者不存在');

  const schedules = runAll(`
    SELECT ds.*, d.name as doctor_name, d.specialties,
           dep.name as department_name, dep.id as department_id,
           c.id as campus_id, c.name as campus_name, c.latitude, c.longitude
    FROM doctor_schedules ds
    JOIN doctors d ON ds.doctor_id = d.id
    JOIN departments dep ON ds.department_id = dep.id
    JOIN campuses c ON ds.campus_id = c.id
    WHERE dep.category = ? AND ds.schedule_date = ? AND ds.status = 'available' AND ds.current_patients < ds.max_patients
    ORDER BY ds.start_time
  `, [req.departmentCategory, req.preferredDate]);

  if (schedules.length === 0) {
    return { recommendations: [], message: '所选日期无可用排班，请调整日期或科室' };
  }

  const candidates: SlotCandidate[] = (schedules as any[]).map(s => {
    const patientLat = patient.latitude || 0;
    const patientLon = patient.longitude || 0;
    const distance = haversineDistance(patientLat, patientLon, s.latitude, s.longitude);
    const distanceScore = Math.max(0, 100 - distance * 10);
    const availabilityScore = ((s.max_patients - s.current_patients) / s.max_patients) * 100;
    const totalScore = distanceScore * 0.4 + availabilityScore * 0.6;

    return {
      campusId: s.campus_id,
      campusName: s.campus_name,
      departmentId: s.department_id,
      departmentName: s.department_name,
      doctorId: s.doctor_id,
      doctorName: s.doctor_name,
      scheduleId: s.id,
      date: s.schedule_date,
      startTime: s.start_time,
      endTime: s.end_time,
      remainingSlots: s.max_patients - s.current_patients,
      distanceScore: Math.round(distanceScore * 100) / 100,
      availabilityScore: Math.round(availabilityScore * 100) / 100,
      totalScore: Math.round(totalScore * 100) / 100,
    };
  });

  candidates.sort((a, b) => b.totalScore - a.totalScore);

  return { recommendations: candidates.slice(0, 5) };
}

export function lockAppointment(data: {
  patientId: string;
  scheduleId: string;
  campusId: string;
  departmentId: string;
  doctorId: string;
  symptoms?: string;
}): any {
  const schedule = runGet('SELECT * FROM doctor_schedules WHERE id = ?', [data.scheduleId]);

  if (!schedule) throw new Error('排班不存在');
  if (schedule.status !== 'available') throw new Error('该排班已不可用，请选择其他时段');
  if (schedule.current_patients >= schedule.max_patients) {
    return { success: false, message: '该时段已满，存在预约冲突，请调整时段或院区' };
  }

  const existing = runGet(`
    SELECT * FROM appointments
    WHERE patient_id = ? AND appointment_date = ? AND start_time = ? AND status IN ('locked', 'confirmed')
  `, [data.patientId, schedule.schedule_date, schedule.start_time]);

  if (existing) {
    return { success: false, message: '该时段已有预约，存在时间冲突，请调整时段' };
  }

  const id = uuidv4();
  const now = new Date().toISOString();
  const isCross = data.campusId !== schedule.campus_id ? 1 : 0;

  runTransaction(() => {
    runRun(`
      INSERT INTO appointments (id, patient_id, doctor_id, campus_id, department_id, schedule_id, appointment_date, start_time, end_time, status, symptoms, is_cross_campus, recommended_campus, recommendation_score, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'locked', ?, ?, ?, ?, ?)
    `, [id, data.patientId, data.doctorId, data.campusId, data.departmentId, data.scheduleId,
      schedule.schedule_date, schedule.start_time, schedule.end_time,
      data.symptoms || null, isCross, data.campusId, schedule.campus_id === data.campusId ? 100 : 80, now]);

    runRun('UPDATE doctor_schedules SET current_patients = current_patients + 1 WHERE id = ?', [data.scheduleId]);
  });

  const appointment = runGet('SELECT * FROM appointments WHERE id = ?', [id]);

  pushNotification({
    recipientType: 'patient',
    recipientId: data.patientId,
    title: '预约锁定成功',
    content: `您已成功锁定${schedule.schedule_date} ${schedule.start_time}-${schedule.end_time}的预约，请在15分钟内确认`,
    notificationType: 'appointment_lock',
    relatedId: id,
  });

  pushNotification({
    recipientType: 'doctor',
    recipientId: data.doctorId,
    title: '新增预约患者',
    content: `${schedule.schedule_date} ${schedule.start_time}-${schedule.end_time}有新增预约患者`,
    notificationType: 'appointment_new',
    relatedId: id,
  });

  return { success: true, appointment, message: '预约已锁定，请在15分钟内确认' };
}

export function confirmAppointment(appointmentId: string): any {
  const appointment = runGet('SELECT * FROM appointments WHERE id = ?', [appointmentId]);
  if (!appointment) throw new Error('预约不存在');
  if (appointment.status !== 'locked') throw new Error('预约状态不可确认');

  runRun("UPDATE appointments SET status = 'confirmed' WHERE id = ?", [appointmentId]);

  pushNotification({
    recipientType: 'patient',
    recipientId: appointment.patient_id,
    title: '预约确认成功',
    content: `您的${appointment.appointment_date} ${appointment.start_time}预约已确认`,
    notificationType: 'appointment_confirm',
    relatedId: appointmentId,
  });

  return { success: true, message: '预约确认成功' };
}

export function cancelAppointment(appointmentId: string, reason?: string): any {
  const appointment = runGet('SELECT * FROM appointments WHERE id = ?', [appointmentId]);
  if (!appointment) throw new Error('预约不存在');
  if (!['locked', 'confirmed'].includes(appointment.status)) throw new Error('当前状态不可取消');

  runTransaction(() => {
    runRun("UPDATE appointments SET status = 'cancelled' WHERE id = ?", [appointmentId]);
    runRun('UPDATE doctor_schedules SET current_patients = current_patients - 1 WHERE id = ?', [appointment.schedule_id]);
  });

  pushNotification({
    recipientType: 'patient',
    recipientId: appointment.patient_id,
    title: '预约已取消',
    content: `您${appointment.appointment_date}的预约已取消${reason ? '，原因：' + reason : ''}`,
    notificationType: 'appointment_cancel',
    relatedId: appointmentId,
  });

  pushNotification({
    recipientType: 'doctor',
    recipientId: appointment.doctor_id,
    title: '患者取消预约',
    content: `${appointment.appointment_date} ${appointment.start_time}的患者已取消预约`,
    notificationType: 'appointment_cancel',
    relatedId: appointmentId,
  });

  return { success: true, message: '预约已取消' };
}

export function getPatientAppointments(patientId: string): any[] {
  return runAll(`
    SELECT a.*, c.name as campus_name, d.name as doctor_name, dep.name as department_name
    FROM appointments a
    JOIN campuses c ON a.campus_id = c.id
    JOIN doctors d ON a.doctor_id = d.id
    JOIN departments dep ON a.department_id = dep.id
    WHERE a.patient_id = ?
    ORDER BY a.appointment_date DESC, a.start_time DESC
  `, [patientId]);
}

export function rescheduleAppointment(appointmentId: string, newScheduleId: string): any {
  const oldAppt = runGet('SELECT * FROM appointments WHERE id = ?', [appointmentId]);
  if (!oldAppt) throw new Error('原预约不存在');
  if (!['locked', 'confirmed'].includes(oldAppt.status)) throw new Error('当前状态不可改约');

  const newSchedule = runGet('SELECT * FROM doctor_schedules WHERE id = ?', [newScheduleId]);
  if (!newSchedule) throw new Error('新排班不存在');
  if (newSchedule.current_patients >= newSchedule.max_patients) {
    return { success: false, message: '目标时段已满，请选择其他时段' };
  }

  runTransaction(() => {
    runRun('UPDATE doctor_schedules SET current_patients = current_patients - 1 WHERE id = ?', [oldAppt.schedule_id]);
    runRun('UPDATE doctor_schedules SET current_patients = current_patients + 1 WHERE id = ?', [newScheduleId]);
    runRun(`
      UPDATE appointments SET schedule_id = ?, doctor_id = ?, campus_id = ?, department_id = ?,
        appointment_date = ?, start_time = ?, end_time = ?, status = 'locked', created_at = ?
      WHERE id = ?
    `, [newScheduleId, newSchedule.doctor_id, newSchedule.campus_id, newSchedule.department_id,
      newSchedule.schedule_date, newSchedule.start_time, newSchedule.end_time, new Date().toISOString(), appointmentId]);
  });

  pushNotification({
    recipientType: 'patient',
    recipientId: oldAppt.patient_id,
    title: '预约已改期',
    content: `您的预约已调整至${newSchedule.schedule_date} ${newSchedule.start_time}-${newSchedule.end_time}`,
    notificationType: 'appointment_reschedule',
    relatedId: appointmentId,
  });

  return { success: true, message: '预约改期成功，请在15分钟内确认' };
}
