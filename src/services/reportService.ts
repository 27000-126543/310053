import { runGet, runAll, runRun } from '../database';
import { v4 as uuidv4 } from 'uuid';

interface ReportQuery {
  reportDate?: string;
  campusId?: string;
  startDate?: string;
  endDate?: string;
}

export function generateDailyReport(reportDate?: string): any {
  const date = reportDate || new Date().toISOString().split('T')[0];

  const campuses = runAll('SELECT * FROM campuses') as any[];
  const reports: any[] = [];

  for (const campus of campuses) {
    const outpatientResult = runGet(`
      SELECT COUNT(*) as count FROM appointments
      WHERE campus_id = ? AND appointment_date = ? AND status IN ('confirmed', 'completed')
    `, [campus.id, date]) as any;

    const outpatientCount = outpatientResult?.count || 0;
    const inpatientCount = Math.floor(outpatientCount * 0.25);
    const inpatientRate = outpatientCount > 0 ? Math.round((inpatientCount / outpatientCount) * 10000) / 100 : 0;

    const equipmentBookingsResult = runGet(`
      SELECT COUNT(*) as total FROM equipment_bookings
      WHERE campus_id = ? AND booking_date = ?
    `, [campus.id, date]) as any;

    const equipmentTotalResult = runGet(`
      SELECT COUNT(*) as count FROM equipment WHERE campus_id = ? AND status = 'normal'
    `, [campus.id]) as any;

    const equipmentBookingsTotal = equipmentBookingsResult?.total || 0;
    const equipmentTotal = equipmentTotalResult?.count || 0;
    const maxCapacity = equipmentTotal * 48;
    const examSaturation = maxCapacity > 0 ? Math.round((equipmentBookingsTotal / maxCapacity) * 10000) / 100 : 0;

    const pharmacies = runAll(
      'SELECT id FROM pharmacies WHERE campus_id = ? AND is_external = 0',
      [campus.id]
    ) as any[];

    let totalOut = 0;
    let totalStock = 0;
    for (const ph of pharmacies) {
      const stats = runGet(`
        SELECT SUM(stock_quantity) as total_stock FROM pharmacy_inventory WHERE pharmacy_id = ?
      `, [ph.id]) as any;
      totalStock += stats?.total_stock || 0;
      totalOut += Math.floor(totalStock * 0.15);
    }

    const pharmacyTurnoverRate = totalStock > 0
      ? Math.round((totalOut / totalStock) * 10000) / 100 : 0;

    const reportId = uuidv4();
    const now = new Date().toISOString();

    const existing = runGet(
      'SELECT id FROM daily_reports WHERE report_date = ? AND campus_id = ?',
      [date, campus.id]
    ) as any;

    if (existing) {
      runRun(`
        UPDATE daily_reports SET outpatient_count = ?, inpatient_count = ?, inpatient_rate = ?,
          exam_saturation = ?, pharmacy_turnover_rate = ?, details = ?, created_at = ?
        WHERE id = ?
      `, [outpatientCount, inpatientCount, inpatientRate, examSaturation,
        pharmacyTurnoverRate, JSON.stringify({ totalStock, totalOut }), now, existing.id]);
      reports.push({ reportId: existing.id, campusId: campus.id, campusName: campus.name, reportDate: date, outpatientCount, inpatientCount, inpatientRate, examSaturation, pharmacyTurnoverRate });
    } else {
      runRun(`
        INSERT INTO daily_reports (id, report_date, campus_id, outpatient_count, inpatient_count, inpatient_rate, exam_saturation, pharmacy_turnover_rate, details, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `, [reportId, date, campus.id, outpatientCount, inpatientCount, inpatientRate,
        examSaturation, pharmacyTurnoverRate, JSON.stringify({ totalStock, totalOut }), now]);
      reports.push({ reportId, campusId: campus.id, campusName: campus.name, reportDate: date, outpatientCount, inpatientCount, inpatientRate, examSaturation, pharmacyTurnoverRate });
    }
  }

  return { reportDate: date, reports };
}

export function getReports(query: ReportQuery): any {
  let sql = `
    SELECT dr.*, c.name as campus_name
    FROM daily_reports dr
    JOIN campuses c ON dr.campus_id = c.id
    WHERE 1=1
  `;
  const params: any[] = [];

  if (query.reportDate) {
    sql += ' AND dr.report_date = ?';
    params.push(query.reportDate);
  }
  if (query.campusId) {
    sql += ' AND dr.campus_id = ?';
    params.push(query.campusId);
  }
  if (query.startDate) {
    sql += ' AND dr.report_date >= ?';
    params.push(query.startDate);
  }
  if (query.endDate) {
    sql += ' AND dr.report_date <= ?';
    params.push(query.endDate);
  }

  sql += ' ORDER BY dr.report_date DESC, c.name';

  const reports = runAll(sql, params) as any[];

  const summary = {
    totalOutpatient: 0,
    totalInpatient: 0,
    avgInpatientRate: 0,
    avgExamSaturation: 0,
    avgPharmacyTurnover: 0,
  };

  for (const r of reports) {
    summary.totalOutpatient += r.outpatient_count || 0;
    summary.totalInpatient += r.inpatient_count || 0;
  }

  if (reports.length > 0) {
    summary.avgInpatientRate = Math.round(
      reports.reduce((s: number, r: any) => s + (r.inpatient_rate || 0), 0) / reports.length * 100
    ) / 100;
    summary.avgExamSaturation = Math.round(
      reports.reduce((s: number, r: any) => s + (r.exam_saturation || 0), 0) / reports.length * 100
    ) / 100;
    summary.avgPharmacyTurnover = Math.round(
      reports.reduce((s: number, r: any) => s + (r.pharmacy_turnover_rate || 0), 0) / reports.length * 100
    ) / 100;
  }

  return { reports, summary };
}

export function exportReports(query: ReportQuery, format: 'json' | 'csv'): any {
  const data = getReports(query);

  if (format === 'csv') {
    const headers = '日期,院区,门诊量,住院数,住院率,检查饱和度,药房周转率\n';
    const rows = data.reports.map((r: any) =>
      `${r.report_date},${r.campus_name},${r.outpatient_count},${r.inpatient_count},${r.inpatient_rate}%,${r.exam_saturation}%,${r.pharmacy_turnover_rate}%`
    ).join('\n');
    return { format: 'csv', content: headers + rows };
  }

  return { format: 'json', content: data };
}
