import { Router, Request, Response } from 'express';
import {
  getCampusPharmacyInventory,
  getAllCampusInventorySummary,
  createTransferRequest,
  approveTransfer,
  rejectTransfer,
  getTransferList,
  checkAndAutoTriggerLowStock,
} from '../services/pharmacyService';

const router = Router();

router.get('/inventory/campus/:campusId', (req: Request, res: Response) => {
  try {
    const result = getCampusPharmacyInventory(req.params.campusId as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/inventory/summary', (_req: Request, res: Response) => {
  try {
    const result = getAllCampusInventorySummary();
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.post('/transfers', (req: Request, res: Response) => {
  try {
    const result = createTransferRequest(req.body);
    if (result.success === false) {
      res.status(409).json({ success: false, message: result.message });
    } else {
      res.json({ success: true, data: result });
    }
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/transfers/:transferId/approve', (req: Request, res: Response) => {
  try {
    const result = approveTransfer(req.params.transferId as string, req.body.approvedBy);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/transfers/:transferId/reject', (req: Request, res: Response) => {
  try {
    const result = rejectTransfer(req.params.transferId as string, req.body.approvedBy);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/transfers', (req: Request, res: Response) => {
  try {
    const result = getTransferList(req.query.status as string);
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.post('/auto-trigger', (_req: Request, res: Response) => {
  try {
    const result = checkAndAutoTriggerLowStock();
    res.json({ success: true, data: { triggeredTransfers: result, count: result.length } });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

export default router;
