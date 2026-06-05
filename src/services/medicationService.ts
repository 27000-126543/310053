import { runGet, runAll, runRun } from '../database';
import { v4 as uuidv4 } from 'uuid';
import { pushNotification } from './notificationService';

interface MedicationPlanItem {
  medicationId: string;
  dosage: string;
  frequency: string;
  duration: string;
  notes?: string;
}

interface CreateMedicationPlanRequest {
  patientId: string;
  campusId: string;
  medications: MedicationPlanItem[];
  startDate: string;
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

export function createMedicationPlan(req: CreateMedicationPlanRequest): any {
  const patient = runGet('SELECT * FROM patients WHERE id = ?', [req.patientId]);
  if (!patient) throw new Error('患者不存在');

  const results: any[] = [];
  const now = new Date().toISOString();

  for (const med of req.medications) {
    const medication = runGet('SELECT * FROM medications WHERE id = ?', [med.medicationId]);
    if (!medication) continue;

    const startDate = req.startDate;
    const durationDays = parseInt(med.duration) || 7;
    const endDate = new Date(new Date(startDate).getTime() + durationDays * 24 * 60 * 60 * 1000)
      .toISOString().split('T')[0];

    const pharmacies = runAll(`
      SELECT p.*, pi.stock_quantity, pi.price,
             c.name as campus_name
      FROM pharmacies p
      JOIN pharmacy_inventory pi ON p.id = pi.pharmacy_id
      JOIN campuses c ON p.campus_id = c.id
      WHERE pi.medication_id = ? AND pi.stock_quantity > 0
    `, [med.medicationId]) as any[];

    const patientLat = patient.latitude || 0;
    const patientLon = patient.longitude || 0;

    const pharmacyRecommendations = pharmacies
      .map(p => ({
        pharmacyId: p.id,
        pharmacyName: p.name,
        campusName: p.campus_name,
        address: p.address,
        isExternal: p.is_external === 1,
        stockQuantity: p.stock_quantity,
        price: p.price,
        distance: haversineDistance(patientLat, patientLon, p.latitude || 0, p.longitude || 0),
        recommendationScore: 0,
      }))
      .map(p => ({
        ...p,
        recommendationScore: Math.round((Math.max(0, 100 - p.distance * 10) * 0.5 + Math.min(p.stockQuantity, 100) * 0.3 + (p.isExternal ? 0 : 20)) * 100) / 100,
      }))
      .sort((a, b) => b.recommendationScore - a.recommendationScore);

    const recommendedPharmacy = pharmacyRecommendations[0] || null;

    const planId = uuidv4();
    runRun(`
      INSERT INTO medication_plans (id, patient_id, campus_id, medication_id, dosage, frequency, duration, start_date, end_date, recommended_pharmacy_id, status, notes, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)
    `, [planId, req.patientId, req.campusId, med.medicationId, med.dosage, med.frequency,
      med.duration, startDate, endDate, recommendedPharmacy?.pharmacyId || null,
      med.notes || null, now]);

    results.push({
      planId,
      medicationName: medication.name,
      dosage: med.dosage,
      frequency: med.frequency,
      duration: med.duration,
      startDate,
      endDate,
      recommendedPharmacy,
      pharmacyRecommendations: pharmacyRecommendations.slice(0, 3),
    });
  }

  pushNotification({
    recipientType: 'patient',
    recipientId: req.patientId,
    title: '出院用药计划已生成',
    content: `您的用药计划已生成，共${results.length}种药品，已为您推荐取药药房，请查看详情`,
    notificationType: 'medication_plan',
    relatedId: req.patientId,
  });

  for (const plan of results) {
    pushNotification({
      recipientType: 'patient',
      recipientId: req.patientId,
      title: '用药提醒',
      content: `请按时服用${plan.medicationName}，剂量：${plan.dosage}，频次：${plan.frequency}`,
      notificationType: 'medication_reminder',
      relatedId: plan.planId,
    });

    if (plan.recommendedPharmacy) {
      pushNotification({
        recipientType: 'patient',
        recipientId: req.patientId,
        title: '取药提醒',
        content: `${plan.medicationName}推荐前往${plan.recommendedPharmacy.pharmacyName}取药，库存充足`,
        notificationType: 'pharmacy_reminder',
        relatedId: plan.planId,
      });
    }
  }

  return {
    patientId: req.patientId,
    medications: results,
    message: '用药计划已生成并推荐取药药房',
  };
}

export function getPatientMedicationPlans(patientId: string): any[] {
  return runAll(`
    SELECT mp.*, m.name as medication_name, m.category, m.specification, m.unit,
           p.name as pharmacy_name, p.address as pharmacy_address
    FROM medication_plans mp
    JOIN medications m ON mp.medication_id = m.id
    LEFT JOIN pharmacies p ON mp.recommended_pharmacy_id = p.id
    WHERE mp.patient_id = ?
    ORDER BY mp.created_at DESC
  `, [patientId]);
}

export function updateMedicationPlanStatus(planId: string, status: string): any {
  const plan = runGet('SELECT * FROM medication_plans WHERE id = ?', [planId]);
  if (!plan) throw new Error('用药计划不存在');

  runRun('UPDATE medication_plans SET status = ? WHERE id = ?', [status, planId]);

  return { success: true, message: '用药计划状态已更新' };
}

export function getPharmacyRecommendations(patientId: string, medicationId: string): any {
  const patient = runGet('SELECT * FROM patients WHERE id = ?', [patientId]);
  if (!patient) throw new Error('患者不存在');

  const pharmacies = runAll(`
    SELECT p.*, pi.stock_quantity, pi.price, c.name as campus_name
    FROM pharmacies p
    JOIN pharmacy_inventory pi ON p.id = pi.pharmacy_id
    LEFT JOIN campuses c ON p.campus_id = c.id
    WHERE pi.medication_id = ? AND pi.stock_quantity > 0
  `, [medicationId]) as any[];

  const patientLat = patient.latitude || 0;
  const patientLon = patient.longitude || 0;

  const recommendations = pharmacies
    .map(p => ({
      pharmacyId: p.id,
      pharmacyName: p.name,
      campusName: p.campus_name,
      address: p.address,
      stockQuantity: p.stock_quantity,
      price: p.price,
      distance: haversineDistance(patientLat, patientLon, p.latitude || 0, p.longitude || 0),
    }))
    .sort((a, b) => a.distance - b.distance);

  return { medicationId, recommendations };
}
