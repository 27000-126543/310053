import { runGet, runAll, runRun, runTransaction } from '../database';
import { v4 as uuidv4 } from 'uuid';
import { pushNotification } from './notificationService';

interface BookEquipmentRequest {
  patientId: string;
  equipmentId: string;
  campusId: string;
  departmentId: string;
  bookingDate: string;
  preferredStartTime?: string;
  examType: string;
  urgencyLevel?: 'normal' | 'urgent' | 'emergency';
}

function getTimeSlots(start: string, end: string, durationMinutes: number): string[] {
  const slots: string[] = [];
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  let currentMinutes = sh * 60 + sm;
  const endMinutes = eh * 60 + em;
  while (currentMinutes + durationMinutes <= endMinutes) {
    const h = Math.floor(currentMinutes / 60).toString().padStart(2, '0');
    const m = (currentMinutes % 60).toString().padStart(2, '0');
    slots.push(`${h}:${m}`);
    currentMinutes += durationMinutes;
  }
  return slots;
}

function calculateEndTime(startTime: string, durationMinutes: number): string {
  const [h, m] = startTime.split(':').map(Number);
  const totalMinutes = h * 60 + m + durationMinutes;
  const eh = Math.floor(totalMinutes / 60).toString().padStart(2, '0');
  const em = (totalMinutes % 60).toString().padStart(2, '0');
  return `${eh}:${em}`;
}

export function getEquipmentUtilization(campusId: string, date: string): any {
  const equipment = runAll(`
    SELECT e.*, dep.name as department_name
    FROM equipment e
    JOIN departments dep ON e.department_id = dep.id
    WHERE e.campus_id = ? AND e.status = 'normal'
  `, [campusId]) as any[];

  const utilization = equipment.map(eq => {
    const bookings = runAll(`
      SELECT * FROM equipment_bookings
      WHERE equipment_id = ? AND booking_date = ? AND status IN ('booked', 'in_progress')
      ORDER BY start_time
    `, [eq.id, date]) as any[];

    const totalSlots = 48;
    const usedSlots = bookings.reduce((acc: number, b: any) => {
      const [sh, sm] = b.start_time.split(':').map(Number);
      const [eh, em] = b.end_time.split(':').map(Number);
      return acc + ((eh * 60 + em) - (sh * 60 + sm)) / 30;
    }, 0);

    return {
      equipmentId: eq.id,
      equipmentName: eq.name,
      equipmentType: eq.equipment_type,
      departmentName: eq.department_name,
      totalSlots,
      usedSlots: Math.round(usedSlots),
      availableSlots: Math.round(totalSlots - usedSlots),
      utilizationRate: Math.round((usedSlots / totalSlots) * 10000) / 100,
      bookings: bookings.map(b => ({
        startTime: b.start_time,
        endTime: b.end_time,
        urgencyLevel: b.urgency_level,
        status: b.status,
      })),
    };
  });

  return { campusId, date, equipmentUtilization: utilization };
}

export function bookEquipmentExam(req: BookEquipmentRequest): any {
  const equipment = runGet('SELECT * FROM equipment WHERE id = ?', [req.equipmentId]);
  if (!equipment) throw new Error('设备不存在');
  if (equipment.status !== 'normal') throw new Error('设备当前不可用');

  const urgencyLevel = req.urgencyLevel || 'normal';
  const examDuration = 30;
  const workStart = '08:00';
  const workEnd = '17:00';
  const allSlots = getTimeSlots(workStart, workEnd, examDuration);

  const existingBookings = runAll(`
    SELECT * FROM equipment_bookings
    WHERE equipment_id = ? AND booking_date = ? AND status IN ('booked', 'in_progress')
    ORDER BY start_time
  `, [req.equipmentId, req.bookingDate]) as any[];

  const bookedTimes = new Set(existingBookings.map(b => b.start_time));
  const availableSlots = allSlots.filter(s => !bookedTimes.has(s));

  if (availableSlots.length === 0) {
    return { success: false, message: '该设备当日已排满，请选择其他日期或设备' };
  }

  let assignedSlot: string;

  let adjustedBooking: any = null;

  if (urgencyLevel === 'emergency') {
    assignedSlot = allSlots[0];

    runTransaction(() => {
      const existingAtSlot = runGet(`
        SELECT * FROM equipment_bookings
        WHERE equipment_id = ? AND booking_date = ? AND start_time = ? AND status = 'booked'
          AND urgency_level = 'normal'
        LIMIT 1
      `, [req.equipmentId, req.bookingDate, assignedSlot]);

      if (existingAtSlot) {
        const nextAvailable = availableSlots[0];
        runRun(`
          UPDATE equipment_bookings SET start_time = ?, end_time = ?
          WHERE id = ?
        `, [nextAvailable, calculateEndTime(nextAvailable, examDuration), existingAtSlot.id]);

        adjustedBooking = {
          patientId: existingAtSlot.patient_id,
          nextAvailable,
          examType: req.examType,
          bookingId: existingAtSlot.id,
        };
      }
    });

    if (adjustedBooking) {
      pushNotification({
        recipientType: 'patient',
        recipientId: adjustedBooking.patientId,
        title: '检查时间调整通知',
        content: `您的${adjustedBooking.examType}检查因紧急患者优先，时间调整至${adjustedBooking.nextAvailable}，请留意`,
        notificationType: 'exam_reschedule',
        relatedId: adjustedBooking.bookingId,
      });
    }
  } else if (urgencyLevel === 'urgent') {
    assignedSlot = availableSlots[0];
  } else {
    if (req.preferredStartTime && availableSlots.includes(req.preferredStartTime)) {
      assignedSlot = req.preferredStartTime;
    } else {
      assignedSlot = availableSlots[0];
    }
  }

  const endTime = calculateEndTime(assignedSlot, examDuration);
  const bookingId = uuidv4();
  const now = new Date().toISOString();

  runRun(`
    INSERT INTO equipment_bookings (id, equipment_id, patient_id, campus_id, booking_date, start_time, end_time, urgency_level, status, department_id, exam_type, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'booked', ?, ?, ?)
  `, [bookingId, req.equipmentId, req.patientId, req.campusId, req.bookingDate,
    assignedSlot, endTime, urgencyLevel, req.departmentId, req.examType, now]);

  pushNotification({
    recipientType: 'patient',
    recipientId: req.patientId,
    title: '检查预约成功',
    content: `您的${req.examType}检查已预约：${req.bookingDate} ${assignedSlot}-${endTime}，${urgencyLevel === 'emergency' ? '（紧急优先安排）' : ''}`,
    notificationType: 'exam_booked',
    relatedId: bookingId,
  });

  const department = runGet('SELECT * FROM departments WHERE id = ?', [req.departmentId]);
  if (department) {
    pushNotification({
      recipientType: 'staff',
      recipientId: req.departmentId,
      title: urgencyLevel === 'emergency' ? '紧急检查通知' : '新增检查预约',
      content: `${urgencyLevel === 'emergency' ? '【紧急】' : ''}${req.examType}检查已预约：${req.bookingDate} ${assignedSlot}`,
      notificationType: 'exam_notification',
      relatedId: bookingId,
    });
  }

  return {
    success: true,
    bookingId,
    assignedSlot,
    endTime,
    urgencyLevel,
    message: urgencyLevel === 'emergency'
      ? '紧急患者已优先插排，原排程已调整'
      : '检查预约成功',
  };
}

export function cancelEquipmentBooking(bookingId: string): any {
  const booking = runGet('SELECT * FROM equipment_bookings WHERE id = ?', [bookingId]);
  if (!booking) throw new Error('预约不存在');

  runRun("UPDATE equipment_bookings SET status = 'cancelled' WHERE id = ?", [bookingId]);

  pushNotification({
    recipientType: 'patient',
    recipientId: booking.patient_id,
    title: '检查预约已取消',
    content: `您的${booking.exam_type}检查预约已取消`,
    notificationType: 'exam_cancel',
    relatedId: bookingId,
  });

  return { success: true, message: '检查预约已取消' };
}

export function getPatientEquipmentBookings(patientId: string): any[] {
  return runAll(`
    SELECT eb.*, e.name as equipment_name, e.equipment_type,
           c.name as campus_name, dep.name as department_name
    FROM equipment_bookings eb
    JOIN equipment e ON eb.equipment_id = e.id
    JOIN campuses c ON eb.campus_id = c.id
    JOIN departments dep ON eb.department_id = dep.id
    WHERE eb.patient_id = ?
    ORDER BY eb.booking_date DESC, eb.start_time
  `, [patientId]);
}

export function checkEquipmentAvailability(campusId: string, equipmentType: string, date: string): any {
  const equipment = runAll(`
    SELECT e.* FROM equipment e
    WHERE e.campus_id = ? AND e.equipment_type = ? AND e.status = 'normal'
  `, [campusId, equipmentType]) as any[];

  const result = equipment.map(eq => {
    const bookings = runAll(`
      SELECT start_time, end_time, urgency_level FROM equipment_bookings
      WHERE equipment_id = ? AND booking_date = ? AND status IN ('booked', 'in_progress')
      ORDER BY start_time
    `, [eq.id, date]);

    const slots = getTimeSlots('08:00', '17:00', 30);
    const bookedTimes = new Set((bookings as any[]).map(b => b.start_time));
    const availableSlots = slots.filter(s => !bookedTimes.has(s));

    return {
      equipmentId: eq.id,
      equipmentName: eq.name,
      availableSlots,
      totalSlots: slots.length,
      bookedCount: bookedTimes.size,
    };
  });

  return { campusId, equipmentType, date, availability: result };
}
