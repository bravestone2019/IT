import mongoose from 'mongoose';
import { seedRoomCatalog } from './roomCatalog.js';

export async function connectMongo() {
  const uri = String(process.env.MONGODB_URI || '').trim();
  if (!uri) { console.warn('MongoDB disabled: set MONGODB_URI in backend/.env to enable the room directory.'); return false; }
  try {
    await mongoose.connect(uri, { serverSelectionTimeoutMS: 7000 });
    await seedRoomCatalog();
    console.log(`MongoDB connected; room directory ready (${mongoose.connection.name}).`);
    return true;
  } catch (error) {
    console.error(`MongoDB connection failed: ${error.message}`);
    return false;
  }
}

export const mongoReady = () => mongoose.connection.readyState === 1;
