import mongoose from 'mongoose';

const roomRequestSchema = new mongoose.Schema({
  roomId: { type: mongoose.Schema.Types.ObjectId, ref: 'Room', required: true },
  roomCode: { type: String, required: true, uppercase: true, trim: true, index: true },
  roomName: { type: String, required: true, trim: true },
  date: { type: String, required: true, index: true },
  startTime: { type: String, required: true },
  endTime: { type: String, required: true },
  purpose: { type: String, required: true, trim: true, maxlength: 500 },
  facultyId: { type: String, required: true, index: true },
  facultyName: { type: String, required: true },
  facultyCode: { type: String, default: '' },
  status: { type: String, enum: ['pending', 'approved', 'rejected'], default: 'pending', index: true },
  decisionNote: { type: String, default: '', maxlength: 500 },
  decidedBy: { type: String, default: '' },
  decidedAt: { type: Date, default: null },
}, { timestamps: true });

roomRequestSchema.index({ roomCode: 1, date: 1, status: 1, startTime: 1, endTime: 1 });

export default mongoose.models.RoomRequest || mongoose.model('RoomRequest', roomRequestSchema);
