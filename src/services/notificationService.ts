import { runRun, runAll, runGet } from '../database';
import { v4 as uuidv4 } from 'uuid';

export interface NotificationPayload {
  recipientType: 'patient' | 'doctor' | 'staff';
  recipientId: string;
  title: string;
  content: string;
  notificationType: string;
  relatedId?: string;
}

const subscribers: Map<string, Array<(notification: any) => void>> = new Map();

export function subscribe(recipientType: string, recipientId: string, callback: (notification: any) => void): () => void {
  const key = `${recipientType}:${recipientId}`;
  if (!subscribers.has(key)) {
    subscribers.set(key, []);
  }
  subscribers.get(key)!.push(callback);
  return () => {
    const callbacks = subscribers.get(key);
    if (callbacks) {
      const idx = callbacks.indexOf(callback);
      if (idx > -1) callbacks.splice(idx, 1);
    }
  };
}

export function pushNotification(payload: NotificationPayload): any {
  const id = uuidv4();
  const now = new Date().toISOString();

  runRun(`
    INSERT INTO notifications (id, recipient_type, recipient_id, title, content, notification_type, related_id, is_read, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)
  `, [id, payload.recipientType, payload.recipientId, payload.title, payload.content, payload.notificationType, payload.relatedId || null, now]);

  const notification = {
    id,
    ...payload,
    isRead: false,
    createdAt: now,
  };

  const key = `${payload.recipientType}:${payload.recipientId}`;
  const callbacks = subscribers.get(key);
  if (callbacks) {
    callbacks.forEach(cb => cb(notification));
  }

  return notification;
}

export function getNotifications(recipientType: string, recipientId: string, limit: number = 50): any[] {
  return runAll(`
    SELECT * FROM notifications
    WHERE recipient_type = ? AND recipient_id = ?
    ORDER BY created_at DESC LIMIT ?
  `, [recipientType, recipientId, limit]);
}

export function markAsRead(notificationId: string): void {
  runRun('UPDATE notifications SET is_read = 1 WHERE id = ?', [notificationId]);
}

export function markAllAsRead(recipientType: string, recipientId: string): void {
  runRun('UPDATE notifications SET is_read = 1 WHERE recipient_type = ? AND recipient_id = ? AND is_read = 0', [recipientType, recipientId]);
}

export function getUnreadCount(recipientType: string, recipientId: string): number {
  const row = runGet(`
    SELECT COUNT(*) as count FROM notifications
    WHERE recipient_type = ? AND recipient_id = ? AND is_read = 0
  `, [recipientType, recipientId]) as any;
  return row?.count || 0;
}
