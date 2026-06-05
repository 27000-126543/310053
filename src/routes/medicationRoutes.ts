import { Router, Request, Response } from 'express';
import {
  createMedicationPlan,
  getPatientMedicationPlans,
  updateMedicationPlanStatus,
  getPharmacyRecommendations,
} from '../services/medicationService';

const router = Router();

router.post('/plans', (req: Request, res: Response) => {
  try {
    const result = createMedicationPlan(req.body);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/plans/patient/:patientId', (req: Request, res: Response) => {
  try {
    const result = getPatientMedicationPlans(req.params.patientId as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/plans/:planId/status', (req: Request, res: Response) => {
  try {
    const result = updateMedicationPlanStatus(req.params.planId as string, req.body.status);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/pharmacy-recommendations/:patientId/:medicationId', (req: Request, res: Response) => {
  try {
    const result = getPharmacyRecommendations(req.params.patientId as string, req.params.medicationId as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

export default router;
