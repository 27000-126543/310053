import { Router, Request, Response } from 'express';
import {
  recommendBestSlot,
  lockAppointment,
  confirmAppointment,
  cancelAppointment,
  getPatientAppointments,
  rescheduleAppointment,
} from '../services/appointmentService';

const router = Router();

router.post('/recommend', (req: Request, res: Response) => {
  try {
    const result = recommendBestSlot(req.body);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.post('/lock', (req: Request, res: Response) => {
  try {
    const result = lockAppointment(req.body);
    if (result.success === false) {
      res.status(409).json({ success: false, message: result.message });
    } else {
      res.json({ success: true, data: result });
    }
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/:id/confirm', (req: Request, res: Response) => {
  try {
    const result = confirmAppointment(req.params.id as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/:id/cancel', (req: Request, res: Response) => {
  try {
    const result = cancelAppointment(req.params.id as string, req.body.reason);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/:id/reschedule', (req: Request, res: Response) => {
  try {
    const result = rescheduleAppointment(req.params.id as string, req.body.newScheduleId);
    if (result.success === false) {
      res.status(409).json({ success: false, message: result.message });
    } else {
      res.json({ success: true, data: result });
    }
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/patient/:patientId', (req: Request, res: Response) => {
  try {
    const result = getPatientAppointments(req.params.patientId as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

export default router;
