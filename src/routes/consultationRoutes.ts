import { Router, Request, Response } from 'express';
import {
  createConsultation,
  respondToConsultationInvitation,
  getConsultationDetail,
  getDoctorConsultations,
  updateConsultationResult,
} from '../services/consultationService';

const router = Router();

router.post('/', (req: Request, res: Response) => {
  try {
    const result = createConsultation(req.body);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/members/:memberId/respond', (req: Request, res: Response) => {
  try {
    const result = respondToConsultationInvitation(req.params.memberId as string, req.body.accept);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/:id', (req: Request, res: Response) => {
  try {
    const result = getConsultationDetail(req.params.id as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(404).json({ success: false, message: error.message });
  }
});

router.get('/doctor/:doctorId', (req: Request, res: Response) => {
  try {
    const result = getDoctorConsultations(req.params.doctorId as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/:id/result', (req: Request, res: Response) => {
  try {
    const result = updateConsultationResult(req.params.id as string, req.body.result, req.body.treatmentPlan);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

export default router;
