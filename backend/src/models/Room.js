import mongoose from 'mongoose';

const roomSchema = new mongoose.Schema({
  code: { type: String, required: true, unique: true, uppercase: true, trim: true, index: true },
  name: { type: String, required: true, trim: true },
  building: { type: String, default: '', trim: true },
  level: { type: Number, default: null },
  aliases: { type: [String], default: [] },
  sources: { type: [String], default: [] },
}, { timestamps: true });

export default mongoose.models.Room || mongoose.model('Room', roomSchema);
