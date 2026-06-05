import { runGet, runAll, runRun } from '../database';
import { v4 as uuidv4 } from 'uuid';
import { pushNotification } from './notificationService';

interface UploadImagingRequest {
  patientId: string;
  campusId: string;
  departmentId: string;
  examType: string;
  bodyPart: string;
  suspectedDisease?: string;
  resultUrl?: string;
}

const DISEASE_SPECIALTY_MAP: Record<string, string[]> = {
  '肺': ['呼吸内科', '胸外科'],
  '心': ['心内科', '心外科'],
  '脑': ['神经内科', '神经外科'],
  '骨': ['骨科', '创伤外科'],
  '肝': ['消化内科', '肝胆外科'],
  '肾': ['肾内科', '泌尿外科'],
  '乳腺': ['乳腺外科', '肿瘤科'],
  '甲状腺': ['内分泌科', '普外科'],
  '胃肠': ['消化内科', '胃肠外科'],
  '肿瘤': ['肿瘤科', '放疗科'],
};

const DEVIATION_THRESHOLD = 30;

function matchDiseaseToSpecialties(suspectedDisease: string): string[] {
  const matchedSpecialties: string[] = [];
  for (const [keyword, specialties] of Object.entries(DISEASE_SPECIALTY_MAP)) {
    if (suspectedDisease.includes(keyword)) {
      matchedSpecialties.push(...specialties);
    }
  }
  return [...new Set(matchedSpecialties)];
}

function generateDraftFindings(examType: string, bodyPart: string, suspectedDisease: string): string {
  return `【影像检查自动初稿】\n检查类型：${examType}\n检查部位：${bodyPart}\n疑似诊断：${suspectedDisease}\n\n待医生进一步确认与补充。`;
}

function generateDraftConclusion(suspectedDisease: string): string {
  return `根据影像学表现，考虑${suspectedDisease}可能，建议结合临床及其他检查进一步评估。`;
}

function calculateDeviationScore(examType: string, bodyPart: string, suspectedDisease: string): number {
  let score = 0;
  const matchedSpecialties = matchDiseaseToSpecialties(suspectedDisease);
  if (matchedSpecialties.length === 0) score += 20;

  if (examType === 'CT' && (bodyPart.includes('脑') || bodyPart.includes('肺'))) score += 5;
  else if (examType === 'MRI' && (bodyPart.includes('骨') || bodyPart.includes('脑'))) score += 5;
  else score += 15;

  if (suspectedDisease.includes('待查') || suspectedDisease.includes('不明')) score += 20;

  return Math.min(score, 100);
}

export function uploadImagingResult(req: UploadImagingRequest): any {
  const patient = runGet('SELECT * FROM patients WHERE id = ?', [req.patientId]);
  if (!patient) throw new Error('患者不存在');

  const imagingId = uuidv4();
  const now = new Date().toISOString();
  const suspectedDisease = req.suspectedDisease || req.bodyPart + '病变待查';

  const matchedSpecialties = matchDiseaseToSpecialties(suspectedDisease);

  let assignedDoctor: any = null;
  if (matchedSpecialties.length > 0) {
    const placeholders = matchedSpecialties.map(() => '?').join(',');
    assignedDoctor = runGet(`
      SELECT d.* FROM doctors d
      JOIN departments dep ON d.department_id = dep.id
      WHERE d.campus_id = ? AND dep.name IN (${placeholders})
      ORDER BY d.title DESC
      LIMIT 1
    `, [req.campusId, ...matchedSpecialties]) || null;
  }

  if (!assignedDoctor) {
    assignedDoctor = runGet(`
      SELECT d.* FROM doctors d
      WHERE d.campus_id = ? AND d.department_id = ?
      ORDER BY d.title DESC
      LIMIT 1
    `, [req.campusId, req.departmentId]) || null;
  }

  runRun(`
    INSERT INTO imaging_exams (id, patient_id, campus_id, department_id, exam_type, body_part, suspected_disease, result_url, status, assigned_doctor_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'assigned', ?, ?)
  `, [imagingId, req.patientId, req.campusId, req.departmentId, req.examType, req.bodyPart,
    suspectedDisease, req.resultUrl || null, assignedDoctor?.id || null, now]);

  if (assignedDoctor) {
    const deviationScore = calculateDeviationScore(req.examType, req.bodyPart, suspectedDisease);
    const reportId = uuidv4();
    const draftFindings = generateDraftFindings(req.examType, req.bodyPart, suspectedDisease);
    const draftConclusion = generateDraftConclusion(suspectedDisease);
    const draftSuggestion = deviationScore > DEVIATION_THRESHOLD
      ? '偏差较大，建议人工复核确认。'
      : '建议结合临床资料进一步评估。';
    const reportStatus = deviationScore > DEVIATION_THRESHOLD ? 'needs_review' : 'draft';

    runRun(`
      INSERT INTO diagnosis_reports (id, imaging_exam_id, doctor_id, patient_id, campus_id, findings, conclusion, suggestion, deviation_score, status, created_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `, [reportId, imagingId, assignedDoctor.id, req.patientId, req.campusId,
      draftFindings, draftConclusion, draftSuggestion, deviationScore, reportStatus, now]);

    pushNotification({
      recipientType: 'doctor',
      recipientId: assignedDoctor.id,
      title: '新增影像诊断任务',
      content: `${patient.name}的${req.examType}检查结果已上传，疑似${suspectedDisease}，请及时诊断${deviationScore > DEVIATION_THRESHOLD ? '（偏差较大，需重点复核）' : ''}`,
      notificationType: 'imaging_assigned',
      relatedId: imagingId,
    });

    if (deviationScore > DEVIATION_THRESHOLD) {
      const seniorDoctor = runGet(`
        SELECT d.* FROM doctors d
        WHERE d.campus_id = ? AND (d.title = '主任医师' OR d.title = '副主任医师')
        AND d.id != ?
        ORDER BY d.title DESC LIMIT 1
      `, [req.campusId, assignedDoctor.id]);

      if (seniorDoctor) {
        runRun('UPDATE diagnosis_reports SET reviewed_by = ? WHERE id = ?', [seniorDoctor.id, reportId]);

        pushNotification({
          recipientType: 'doctor',
          recipientId: seniorDoctor.id,
          title: '影像诊断需人工复核',
          content: `${patient.name}的影像诊断偏差评分${deviationScore}分，超过阈值${DEVIATION_THRESHOLD}，请协助复核`,
          notificationType: 'imaging_review',
          relatedId: reportId,
        });
      }
    }

    return {
      imagingId,
      assignedDoctor: {
        id: assignedDoctor.id,
        name: assignedDoctor.name,
        title: assignedDoctor.title,
      },
      reportId,
      deviationScore,
      reportStatus,
      needsManualReview: deviationScore > DEVIATION_THRESHOLD,
      message: deviationScore > DEVIATION_THRESHOLD
        ? `偏差评分${deviationScore}超过阈值${DEVIATION_THRESHOLD}，已触发人工复核`
        : '诊断报告初稿已生成',
    };
  }

  return {
    imagingId,
    assignedDoctor: null,
    message: '未找到匹配专家，请手动分配',
  };
}

export function getDiagnosisReport(reportId: string): any {
  const report = runGet(`
    SELECT r.*, doc.name as doctor_name, doc.title as doctor_title,
           p.name as patient_name, ie.exam_type, ie.body_part, ie.suspected_disease
    FROM diagnosis_reports r
    JOIN doctors doc ON r.doctor_id = doc.id
    JOIN patients p ON r.patient_id = p.id
    JOIN imaging_exams ie ON r.imaging_exam_id = ie.id
    WHERE r.id = ?
  `, [reportId]);
  if (!report) throw new Error('报告不存在');
  return report;
}

export function updateDiagnosisReport(reportId: string, updates: {
  findings?: string;
  conclusion?: string;
  suggestion?: string;
  status?: string;
}): any {
  const report = runGet('SELECT * FROM diagnosis_reports WHERE id = ?', [reportId]);
  if (!report) throw new Error('报告不存在');

  const setClauses: string[] = [];
  const values: any[] = [];

  if (updates.findings !== undefined) { setClauses.push('findings = ?'); values.push(updates.findings); }
  if (updates.conclusion !== undefined) { setClauses.push('conclusion = ?'); values.push(updates.conclusion); }
  if (updates.suggestion !== undefined) { setClauses.push('suggestion = ?'); values.push(updates.suggestion); }
  if (updates.status !== undefined) { setClauses.push('status = ?'); values.push(updates.status); }

  if (setClauses.length > 0) {
    values.push(reportId);
    runRun(`UPDATE diagnosis_reports SET ${setClauses.join(', ')} WHERE id = ?`, values);
  }

  if (updates.status === 'finalized') {
    runRun("UPDATE imaging_exams SET status = 'diagnosed' WHERE id = ?", [report.imaging_exam_id]);

    pushNotification({
      recipientType: 'patient',
      recipientId: report.patient_id,
      title: '影像诊断报告完成',
      content: '您的影像检查诊断报告已完成，请查看',
      notificationType: 'diagnosis_complete',
      relatedId: reportId,
    });
  }

  return { success: true, message: '报告已更新' };
}

export function getPatientImagingExams(patientId: string): any[] {
  return runAll(`
    SELECT ie.*, c.name as campus_name, dep.name as department_name,
           doc.name as assigned_doctor_name
    FROM imaging_exams ie
    JOIN campuses c ON ie.campus_id = c.id
    JOIN departments dep ON ie.department_id = dep.id
    LEFT JOIN doctors doc ON ie.assigned_doctor_id = doc.id
    WHERE ie.patient_id = ?
    ORDER BY ie.created_at DESC
  `, [patientId]);
}
