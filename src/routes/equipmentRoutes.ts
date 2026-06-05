import { Router, Request, Response } from 'express';
import {
  getEquipmentUtilization,
  bookEquipmentExam,
  cancelEquipmentBooking,
  getPatientEquipmentBookings,
  checkEquipmentAvailability,
} from '../services/equipmentService';

const router = Router();

router.get('/utilization/:campusId', (req: Request, res: Response) => {
  try {
    const result = getEquipmentUtilization(req.params.campusId as string, req.query.date as string || new Date().toISOString().split('T')[0]);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.post('/book', (req: Request, res: Response) => {
  try {
    const result = bookEquipmentExam(req.body);
    if (result.success === false) {
      res.status(409).json({ success: false, message: result.message });
    } else {
      res.json({ success: true, data: result });
    }
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/bookings/:bookingId/cancel', (req: Request, res: Response) => {
  try {
    const result = cancelEquipmentBooking(req.params.bookingId as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/bookings/patient/:patientId', (req: Request, res: Response) => {
  try {
    const result = getPatientEquipmentBookings(req.params.patientId as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/availability/:campusId/:equipmentType', (req: Request, res: Response) => {
  try {
    const result = checkEquipmentAvailability(
      req.params.campusId as string,
      req.params.equipmentType as string,
      req.query.date as string || new Date().toISOString().split('T')[0]
    );
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

export default router;
