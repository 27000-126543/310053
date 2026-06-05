import { Router, Request, Response } from 'express';
import {
  uploadImagingResult,
  getDiagnosisReport,
  updateDiagnosisReport,
  getPatientImagingExams,
} from '../services/imagingService';

const router = Router();

router.post('/upload', (req: Request, res: Response) => {
  try {
    const result = uploadImagingResult(req.body);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/patient/:patientId', (req: Request, res: Response) => {
  try {
    const result = getPatientImagingExams(req.params.patientId as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/reports/:reportId', (req: Request, res: Response) => {
  try {
    const result = getDiagnosisReport(req.params.reportId as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(404).json({ success: false, message: error.message });
  }
});

router.put('/reports/:reportId', (req: Request, res: Response) => {
  try {
    const result = updateDiagnosisReport(req.params.reportId as string, req.body);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

export default router;
