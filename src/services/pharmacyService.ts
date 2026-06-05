import { runGet, runAll, runRun, runTransaction } from '../database';
import { v4 as uuidv4 } from 'uuid';
import { pushNotification } from './notificationService';

const LOW_STOCK_THRESHOLD = 10;

export function getCampusPharmacyInventory(campusId: string): any {
  const pharmacies = runAll(`
    SELECT p.* FROM pharmacies p
    WHERE p.campus_id = ? AND p.is_external = 0
  `, [campusId]) as any[];

  const inventory: any[] = [];
  const lowStockAlerts: any[] = [];

  for (const pharmacy of pharmacies) {
    const items = runAll(`
      SELECT pi.*, m.name as medication_name, m.category, m.specification, m.unit
      FROM pharmacy_inventory pi
      JOIN medications m ON pi.medication_id = m.id
      WHERE pi.pharmacy_id = ?
      ORDER BY m.name
    `, [pharmacy.id]) as any[];

    for (const item of items) {
      inventory.push({
        pharmacyId: pharmacy.id,
        pharmacyName: pharmacy.name,
        medicationId: item.medication_id,
        medicationName: item.medication_name,
        category: item.category,
        specification: item.specification,
        stockQuantity: item.stock_quantity,
        warningQuantity: item.warning_quantity,
        price: item.price,
        isLowStock: item.stock_quantity <= item.warning_quantity,
      });

      if (item.stock_quantity <= item.warning_quantity) {
        lowStockAlerts.push({
          pharmacyId: pharmacy.id,
          pharmacyName: pharmacy.name,
          medicationId: item.medication_id,
          medicationName: item.medication_name,
          stockQuantity: item.stock_quantity,
          warningQuantity: item.warning_quantity,
        });
      }
    }
  }

  return { campusId, inventory, lowStockAlerts };
}

export function getAllCampusInventorySummary(): any {
  const campuses = runAll('SELECT * FROM campuses') as any[];
  const summary: any[] = [];

  for (const campus of campuses) {
    const pharmacies = runAll(`
      SELECT p.id FROM pharmacies p WHERE p.campus_id = ? AND p.is_external = 0
    `, [campus.id]) as any[];

    const pharmacyIds = pharmacies.map(p => p.id);
    if (pharmacyIds.length === 0) continue;

    const placeholders = pharmacyIds.map(() => '?').join(',');

    const items = runAll(`
      SELECT pi.medication_id, m.name as medication_name, m.category,
             SUM(pi.stock_quantity) as total_stock, SUM(pi.warning_quantity) as total_warning
      FROM pharmacy_inventory pi
      JOIN medications m ON pi.medication_id = m.id
      WHERE pi.pharmacy_id IN (${placeholders})
      GROUP BY pi.medication_id
    `, pharmacyIds) as any[];

    summary.push({
      campusId: campus.id,
      campusName: campus.name,
      medications: items,
    });
  }

  return { summary };
}

export function createTransferRequest(data: {
  medicationId: string;
  fromPharmacyId: string;
  toPharmacyId: string;
  quantity: number;
  reason?: string;
}): any {
  const medication = runGet('SELECT * FROM medications WHERE id = ?', [data.medicationId]);
  if (!medication) throw new Error('药品不存在');

  const fromPharmacy = runGet('SELECT * FROM pharmacies WHERE id = ?', [data.fromPharmacyId]);
  const toPharmacy = runGet('SELECT * FROM pharmacies WHERE id = ?', [data.toPharmacyId]);
  if (!fromPharmacy || !toPharmacy) throw new Error('药房不存在');

  const fromInventory = runGet(
    'SELECT * FROM pharmacy_inventory WHERE pharmacy_id = ? AND medication_id = ?',
    [data.fromPharmacyId, data.medicationId]
  );

  if (!fromInventory || fromInventory.stock_quantity < data.quantity) {
    return { success: false, message: '调出药房库存不足' };
  }

  const transferId = uuidv4();
  const now = new Date().toISOString();

  runRun(`
    INSERT INTO pharmacy_transfers (id, medication_id, from_pharmacy_id, to_pharmacy_id, quantity, reason, status, created_at)
    VALUES (?, ?, ?, ?, ?, ?, 'pending', ?)
  `, [transferId, data.medicationId, data.fromPharmacyId, data.toPharmacyId,
    data.quantity, data.reason || '院区间调拨', now]);

  const fromCampus = runGet('SELECT * FROM campuses WHERE id = ?', [fromPharmacy.campus_id]);
  const toCampus = runGet('SELECT * FROM campuses WHERE id = ?', [toPharmacy.campus_id]);

  pushNotification({
    recipientType: 'staff',
    recipientId: fromPharmacy.campus_id,
    title: '药品调拨申请',
    content: `${toCampus?.name || ''}请求从${fromPharmacy.name}调拨${medication.name}${data.quantity}${medication.unit}，请审批`,
    notificationType: 'transfer_request',
    relatedId: transferId,
  });

  return {
    success: true,
    transferId,
    medicationName: medication.name,
    fromPharmacy: fromPharmacy.name,
    toPharmacy: toPharmacy.name,
    quantity: data.quantity,
    status: 'pending',
    message: '调拨申请已创建，等待审批',
  };
}

export function autoTriggerTransfer(toPharmacyId: string, medicationId: string, requiredQuantity: number): any {
  const toPharmacy = runGet('SELECT * FROM pharmacies WHERE id = ?', [toPharmacyId]);
  if (!toPharmacy) throw new Error('目标药房不存在');

  const candidatePharmacies = runAll(`
    SELECT p.*, pi.stock_quantity, c.name as campus_name
    FROM pharmacies p
    JOIN pharmacy_inventory pi ON p.id = pi.pharmacy_id
    JOIN campuses c ON p.campus_id = c.id
    WHERE pi.medication_id = ? AND pi.stock_quantity > pi.warning_quantity AND p.id != ? AND p.is_external = 0
    ORDER BY pi.stock_quantity DESC
  `, [medicationId, toPharmacyId]) as any[];

  if (candidatePharmacies.length === 0) {
    return { success: false, message: '无合适调拨源，库存均不足' };
  }

  const source = candidatePharmacies[0];
  const surplus = source.stock_quantity - (source.stock_quantity * 0.3);
  const transferQuantity = Math.min(Math.ceil(requiredQuantity), Math.floor(surplus));

  if (transferQuantity <= 0) {
    return { success: false, message: '调出药房剩余库存不足' };
  }

  return createTransferRequest({
    medicationId,
    fromPharmacyId: source.id,
    toPharmacyId,
    quantity: transferQuantity,
    reason: `自动触发：${toPharmacy.name}库存不足，从${source.name}调拨`,
  });
}

export function approveTransfer(transferId: string, approvedBy: string): any {
  const transfer = runGet('SELECT * FROM pharmacy_transfers WHERE id = ?', [transferId]);
  if (!transfer) throw new Error('调拨申请不存在');
  if (transfer.status !== 'pending') throw new Error('调拨申请状态不可审批');

  const fromInventory = runGet(
    'SELECT * FROM pharmacy_inventory WHERE pharmacy_id = ? AND medication_id = ?',
    [transfer.from_pharmacy_id, transfer.medication_id]
  );

  if (!fromInventory || fromInventory.stock_quantity < transfer.quantity) {
    runRun("UPDATE pharmacy_transfers SET status = 'rejected' WHERE id = ?", [transferId]);
    return { success: false, message: '调出药房库存已不足，调拨被拒绝' };
  }

  const now = new Date().toISOString();
  runTransaction(() => {
    runRun("UPDATE pharmacy_transfers SET status = 'approved', approved_by = ?, approved_at = ? WHERE id = ?",
      [approvedBy, now, transferId]);

    runRun(
      'UPDATE pharmacy_inventory SET stock_quantity = stock_quantity - ?, last_updated = ? WHERE pharmacy_id = ? AND medication_id = ?',
      [transfer.quantity, now, transfer.from_pharmacy_id, transfer.medication_id]
    );

    const toInventory = runGet(
      'SELECT * FROM pharmacy_inventory WHERE pharmacy_id = ? AND medication_id = ?',
      [transfer.to_pharmacy_id, transfer.medication_id]
    );

    if (toInventory) {
      runRun(
        'UPDATE pharmacy_inventory SET stock_quantity = stock_quantity + ?, last_updated = ? WHERE pharmacy_id = ? AND medication_id = ?',
        [transfer.quantity, now, transfer.to_pharmacy_id, transfer.medication_id]
      );
    } else {
      const invId = uuidv4();
      runRun(`
        INSERT INTO pharmacy_inventory (id, pharmacy_id, medication_id, stock_quantity, warning_quantity, price, last_updated)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `, [invId, transfer.to_pharmacy_id, transfer.medication_id, transfer.quantity,
        LOW_STOCK_THRESHOLD, fromInventory.price, now]);
    }
  });

  const toPharmacy = runGet('SELECT * FROM pharmacies WHERE id = ?', [transfer.to_pharmacy_id]);
  const fromPharmacy = runGet('SELECT * FROM pharmacies WHERE id = ?', [transfer.from_pharmacy_id]);
  const medication = runGet('SELECT * FROM medications WHERE id = ?', [transfer.medication_id]);

  pushNotification({
    recipientType: 'staff',
    recipientId: toPharmacy?.campus_id || '',
    title: '药品调拨已审批',
    content: `从${fromPharmacy?.name}调拨${medication?.name}${transfer.quantity}${medication?.unit || ''}的申请已审批通过`,
    notificationType: 'transfer_approved',
    relatedId: transferId,
  });

  return {
    success: true,
    transferId,
    status: 'approved',
    message: '调拨已审批，库存已更新',
  };
}

export function rejectTransfer(transferId: string, approvedBy: string): any {
  runRun("UPDATE pharmacy_transfers SET status = 'rejected', approved_by = ?, approved_at = ? WHERE id = ?",
    [approvedBy, new Date().toISOString(), transferId]);

  return { success: true, message: '调拨申请已拒绝' };
}

export function getTransferList(status?: string): any[] {
  let query = `
    SELECT pt.*, m.name as medication_name, m.unit,
           fp.name as from_pharmacy_name, tp.name as to_pharmacy_name
    FROM pharmacy_transfers pt
    JOIN medications m ON pt.medication_id = m.id
    JOIN pharmacies fp ON pt.from_pharmacy_id = fp.id
    JOIN pharmacies tp ON pt.to_pharmacy_id = tp.id
  `;
  const params: any[] = [];

  if (status) {
    query += ' WHERE pt.status = ?';
    params.push(status);
  }

  query += ' ORDER BY pt.created_at DESC';

  return runAll(query, params);
}

export function checkAndAutoTriggerLowStock(): any[] {
  const lowStockItems = runAll(`
    SELECT pi.*, m.name as medication_name, m.unit,
           p.name as pharmacy_name, p.campus_id
    FROM pharmacy_inventory pi
    JOIN medications m ON pi.medication_id = m.id
    JOIN pharmacies p ON pi.pharmacy_id = p.id
    WHERE pi.stock_quantity <= pi.warning_quantity AND p.is_external = 0
  `) as any[];

  const triggeredTransfers: any[] = [];

  for (const item of lowStockItems) {
    const result = autoTriggerTransfer(item.pharmacy_id, item.medication_id, item.warning_quantity * 2);
    if (result.success) {
      triggeredTransfers.push(result);
    }
  }

  return triggeredTransfers;
}
