import 'dotenv/config';
import cors from 'cors';
import express from 'express';
import api from './routes/api.js';
import { connectMongo } from './services/mongo.js';

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json());
app.get('/api/health', (_req, res) => res.json({ status: 'ok' }));
app.use('/api', api);
app.use((error, _req, res, _next) => { console.error(error); res.status(500).json({ message: 'An unexpected server error occurred.' }); });

const port = process.env.PORT || 5000;
app.listen(port, () => {
  console.log(`Timetable API listening at http://localhost:${port}`);
  connectMongo();
});
