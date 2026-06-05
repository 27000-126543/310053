import { Router, Request, Response } from 'express';
import {
  generateDailyReport,
  getReports,
  exportReports,
} from '../services/reportService';

const router = Router();

router.post('/generate', (req: Request, res: Response) => {
  try {
    const result = generateDailyReport(req.body.reportDate);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/', (req: Request, res: Response) => {
  try {
    const result = getReports({
      reportDate: req.query.reportDate as string,
      campusId: req.query.campusId as string,
      startDate: req.query.startDate as string,
      endDate: req.query.endDate as string,
    });
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/export', (req: Request, res: Response) => {
  try {
    const format = (req.query.format as string) || 'json';
    const result = exportReports(
      {
        reportDate: req.query.reportDate as string,
        campusId: req.query.campusId as string,
        startDate: req.query.startDate as string,
        endDate: req.query.endDate as string,
      },
      format as 'json' | 'csv'
    );

    if (format === 'csv') {
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', 'attachment; filename=report.csv');
      res.send(result.content);
    } else {
      res.json({ success: true, data: result.content });
    }
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

export default router;
