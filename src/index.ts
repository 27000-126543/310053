import express from 'express';
import cors from 'cors';
import { initDatabase, closeDatabase } from './database';
import { initializeModels } from './models';
import appointmentRoutes from './routes/appointmentRoutes';
import consultationRoutes from './routes/consultationRoutes';
import imagingRoutes from './routes/imagingRoutes';
import medicationRoutes from './routes/medicationRoutes';
import equipmentRoutes from './routes/equipmentRoutes';
import pharmacyRoutes from './routes/pharmacyRoutes';
import reportRoutes from './routes/reportRoutes';
import notificationRoutes from './routes/notificationRoutes';

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());

app.use('/api/appointments', appointmentRoutes);
app.use('/api/consultations', consultationRoutes);
app.use('/api/imaging', imagingRoutes);
app.use('/api/medications', medicationRoutes);
app.use('/api/equipment', equipmentRoutes);
app.use('/api/pharmacy', pharmacyRoutes);
app.use('/api/reports', reportRoutes);
app.use('/api/notifications', notificationRoutes);

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

app.use((err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
  console.error(err.stack);
  res.status(500).json({ success: false, message: '服务器内部错误' });
});

async function startServer() {
  await initDatabase();
  initializeModels();

  const server = app.listen(PORT, () => {
    console.log(`🏥 智慧医疗多院区资源协同与患者全程调度系统`);
    console.log(`📡 服务运行在 http://localhost:${PORT}`);
    console.log(`📋 API文档: http://localhost:${PORT}/api/health`);
  });

  process.on('SIGINT', () => {
    console.log('\n正在关闭服务...');
    server.close();
    closeDatabase();
    process.exit(0);
  });

  process.on('SIGTERM', () => {
    server.close();
    closeDatabase();
    process.exit(0);
  });
}

startServer().catch(err => {
  console.error('服务启动失败:', err);
  process.exit(1);
});

export default app;
