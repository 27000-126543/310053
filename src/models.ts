import { runExec } from './database';

export function initializeModels(): void {
  runExec(`
    CREATE TABLE IF NOT EXISTS campuses (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      address TEXT NOT NULL,
      longitude REAL NOT NULL,
      latitude REAL NOT NULL,
      phone TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS departments (
      id TEXT PRIMARY KEY,
      campus_id TEXT NOT NULL,
      name TEXT NOT NULL,
      category TEXT NOT NULL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (campus_id) REFERENCES campuses(id)
    );

    CREATE TABLE IF NOT EXISTS doctors (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      department_id TEXT NOT NULL,
      campus_id TEXT NOT NULL,
      title TEXT,
      specialties TEXT,
      phone TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (department_id) REFERENCES departments(id),
      FOREIGN KEY (campus_id) REFERENCES campuses(id)
    );

    CREATE TABLE IF NOT EXISTS doctor_schedules (
      id TEXT PRIMARY KEY,
      doctor_id TEXT NOT NULL,
      campus_id TEXT NOT NULL,
      department_id TEXT NOT NULL,
      schedule_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      max_patients INTEGER DEFAULT 20,
      current_patients INTEGER DEFAULT 0,
      status TEXT DEFAULT 'available',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (doctor_id) REFERENCES doctors(id),
      FOREIGN KEY (campus_id) REFERENCES campuses(id),
      FOREIGN KEY (department_id) REFERENCES departments(id)
    );

    CREATE TABLE IF NOT EXISTS patients (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      gender TEXT,
      birth_date TEXT,
      phone TEXT NOT NULL,
      id_card TEXT,
      longitude REAL,
      latitude REAL,
      address TEXT,
      medical_history TEXT,
      allergy_info TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS equipment (
      id TEXT PRIMARY KEY,
      campus_id TEXT NOT NULL,
      department_id TEXT NOT NULL,
      name TEXT NOT NULL,
      equipment_type TEXT NOT NULL,
      status TEXT DEFAULT 'normal',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (campus_id) REFERENCES campuses(id),
      FOREIGN KEY (department_id) REFERENCES departments(id)
    );

    CREATE TABLE IF NOT EXISTS equipment_bookings (
      id TEXT PRIMARY KEY,
      equipment_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      campus_id TEXT NOT NULL,
      booking_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      urgency_level TEXT DEFAULT 'normal',
      status TEXT DEFAULT 'booked',
      department_id TEXT NOT NULL,
      exam_type TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (equipment_id) REFERENCES equipment(id),
      FOREIGN KEY (patient_id) REFERENCES patients(id),
      FOREIGN KEY (campus_id) REFERENCES campuses(id)
    );

    CREATE TABLE IF NOT EXISTS appointments (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      campus_id TEXT NOT NULL,
      department_id TEXT NOT NULL,
      schedule_id TEXT NOT NULL,
      appointment_date TEXT NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      status TEXT DEFAULT 'locked',
      symptoms TEXT,
      is_cross_campus INTEGER DEFAULT 0,
      recommended_campus TEXT,
      recommendation_score REAL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(id),
      FOREIGN KEY (doctor_id) REFERENCES doctors(id),
      FOREIGN KEY (campus_id) REFERENCES campuses(id),
      FOREIGN KEY (department_id) REFERENCES departments(id),
      FOREIGN KEY (schedule_id) REFERENCES doctor_schedules(id)
    );

    CREATE TABLE IF NOT EXISTS consultations (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      primary_doctor_id TEXT NOT NULL,
      campus_id TEXT NOT NULL,
      department_id TEXT NOT NULL,
      disease_type TEXT,
      description TEXT,
      status TEXT DEFAULT 'pending',
      scheduled_time TEXT,
      location TEXT,
      match_score REAL,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(id),
      FOREIGN KEY (primary_doctor_id) REFERENCES doctors(id),
      FOREIGN KEY (campus_id) REFERENCES campuses(id),
      FOREIGN KEY (department_id) REFERENCES departments(id)
    );

    CREATE TABLE IF NOT EXISTS consultation_members (
      id TEXT PRIMARY KEY,
      consultation_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      match_score REAL,
      response_status TEXT DEFAULT 'pending',
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (consultation_id) REFERENCES consultations(id),
      FOREIGN KEY (doctor_id) REFERENCES doctors(id)
    );

    CREATE TABLE IF NOT EXISTS imaging_exams (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      campus_id TEXT NOT NULL,
      department_id TEXT NOT NULL,
      exam_type TEXT NOT NULL,
      body_part TEXT,
      suspected_disease TEXT,
      result_url TEXT,
      status TEXT DEFAULT 'pending',
      assigned_doctor_id TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(id),
      FOREIGN KEY (campus_id) REFERENCES campuses(id),
      FOREIGN KEY (department_id) REFERENCES departments(id),
      FOREIGN KEY (assigned_doctor_id) REFERENCES doctors(id)
    );

    CREATE TABLE IF NOT EXISTS diagnosis_reports (
      id TEXT PRIMARY KEY,
      imaging_exam_id TEXT NOT NULL,
      doctor_id TEXT NOT NULL,
      patient_id TEXT NOT NULL,
      campus_id TEXT NOT NULL,
      findings TEXT,
      conclusion TEXT,
      suggestion TEXT,
      deviation_score REAL DEFAULT 0,
      status TEXT DEFAULT 'draft',
      reviewed_by TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (imaging_exam_id) REFERENCES imaging_exams(id),
      FOREIGN KEY (doctor_id) REFERENCES doctors(id),
      FOREIGN KEY (patient_id) REFERENCES patients(id),
      FOREIGN KEY (campus_id) REFERENCES campuses(id)
    );

    CREATE TABLE IF NOT EXISTS medications (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL,
      category TEXT,
      specification TEXT,
      unit TEXT,
      created_at TEXT DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS pharmacies (
      id TEXT PRIMARY KEY,
      campus_id TEXT,
      name TEXT NOT NULL,
      address TEXT,
      longitude REAL,
      latitude REAL,
      is_external INTEGER DEFAULT 0,
      phone TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (campus_id) REFERENCES campuses(id)
    );

    CREATE TABLE IF NOT EXISTS pharmacy_inventory (
      id TEXT PRIMARY KEY,
      pharmacy_id TEXT NOT NULL,
      medication_id TEXT NOT NULL,
      stock_quantity INTEGER DEFAULT 0,
      warning_quantity INTEGER DEFAULT 10,
      price REAL,
      last_updated TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (pharmacy_id) REFERENCES pharmacies(id),
      FOREIGN KEY (medication_id) REFERENCES medications(id)
    );

    CREATE TABLE IF NOT EXISTS medication_plans (
      id TEXT PRIMARY KEY,
      patient_id TEXT NOT NULL,
      campus_id TEXT NOT NULL,
      medication_id TEXT NOT NULL,
      dosage TEXT NOT NULL,
      frequency TEXT NOT NULL,
      duration TEXT NOT NULL,
      start_date TEXT NOT NULL,
      end_date TEXT,
      recommended_pharmacy_id TEXT,
      status TEXT DEFAULT 'active',
      notes TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (patient_id) REFERENCES patients(id),
      FOREIGN KEY (campus_id) REFERENCES campuses(id),
      FOREIGN KEY (medication_id) REFERENCES medications(id),
      FOREIGN KEY (recommended_pharmacy_id) REFERENCES pharmacies(id)
    );

    CREATE TABLE IF NOT EXISTS pharmacy_transfers (
      id TEXT PRIMARY KEY,
      medication_id TEXT NOT NULL,
      from_pharmacy_id TEXT NOT NULL,
      to_pharmacy_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      reason TEXT,
      status TEXT DEFAULT 'pending',
      approved_by TEXT,
      approved_at TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (medication_id) REFERENCES medications(id),
      FOREIGN KEY (from_pharmacy_id) REFERENCES pharmacies(id),
      FOREIGN KEY (to_pharmacy_id) REFERENCES pharmacies(id)
    );

    CREATE TABLE IF NOT EXISTS daily_reports (
      id TEXT PRIMARY KEY,
      report_date TEXT NOT NULL,
      campus_id TEXT,
      outpatient_count INTEGER DEFAULT 0,
      inpatient_count INTEGER DEFAULT 0,
      inpatient_rate REAL DEFAULT 0,
      exam_saturation REAL DEFAULT 0,
      pharmacy_turnover_rate REAL DEFAULT 0,
      total_revenue REAL DEFAULT 0,
      details TEXT,
      created_at TEXT DEFAULT (datetime('now')),
      FOREIGN KEY (campus_id) REFERENCES campuses(id)
    );

    CREATE TABLE IF NOT EXISTS notifications (
      id TEXT PRIMARY KEY,
      recipient_type TEXT NOT NULL,
      recipient_id TEXT NOT NULL,
      title TEXT NOT NULL,
      content TEXT NOT NULL,
      notification_type TEXT NOT NULL,
      related_id TEXT,
      is_read INTEGER DEFAULT 0,
      created_at TEXT DEFAULT (datetime('now'))
    );
  `);
}
