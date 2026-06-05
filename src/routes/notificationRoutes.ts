import { Router, Request, Response } from 'express';
import {
  getNotifications,
  markAsRead,
  markAllAsRead,
  getUnreadCount,
  subscribe,
} from '../services/notificationService';

const router = Router();

router.get('/:recipientType/:recipientId', (req: Request, res: Response) => {
  try {
    const result = getNotifications(
      req.params.recipientType as string,
      req.params.recipientId as string,
      parseInt(req.query.limit as string) || 50
    );
    res.json({ success: true, data: result });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/:notificationId/read', (req: Request, res: Response) => {
  try {
    markAsRead(req.params.notificationId as string);
    res.json({ success: true, message: '已标记为已读' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.put('/:recipientType/:recipientId/read-all', (req: Request, res: Response) => {
  try {
    markAllAsRead(req.params.recipientType as string, req.params.recipientId as string);
    res.json({ success: true, message: '已全部标记为已读' });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/:recipientType/:recipientId/unread-count', (req: Request, res: Response) => {
  try {
    const count = getUnreadCount(req.params.recipientType as string, req.params.recipientId as string);
    res.json({ success: true, data: { count } });
  } catch (error: any) {
    res.status(400).json({ success: false, message: error.message });
  }
});

router.get('/sse/:recipientType/:recipientId', (req: Request, res: Response) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');

  const unsubscribe = subscribe(
    req.params.recipientType as string,
    req.params.recipientId as string,
    (notification) => {
      res.write(`data: ${JSON.stringify(notification)}\n\n`);
    }
  );

  req.on('close', () => {
    unsubscribe();
  });
});

export default router;
