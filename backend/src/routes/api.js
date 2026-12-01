import { randomUUID, randomBytes, scryptSync, timingSafeEqual, createPublicKey, verify as verifySignature } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import Room from '../models/Room.js';
import RoomRequest from '../models/RoomRequest.js';
import { mongoReady } from '../services/mongo.js';
import { normalizeRoomCode, syncTimetableRooms } from '../services/roomCatalog.js';
import { demoUsers } from '../data/demo.js';
import { requireAuth } from '../middleware/auth.js';
import { readStore, uploadsDir, writeStore } from '../services/persistence.js';
import { inspectTimetableWorkbook } from '../services/xlsxImport.js';

const router = Router();
let googleCertCache = { certs: {}, expiresAt: 0 };
const years = user => {
  const end = Math.min(new Date().getFullYear(), user.admissionYear + user.courseDuration - 1);
  return end < user.admissionYear ? [] : Array.from({ length: end - user.admissionYear + 1 }, (_, i) => user.admissionYear + i);
};
const norm = value => String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/^([1-9])MC([1-9])$/, '$1MCA$2');
const role = expected => (req, res, next) => req.student?.role === expected ? next() : res.status(403).json({ message: `This action requires the ${expected} role.` });
const scopeMatches = (event, user, store) => {
  if (event.scope === 'all' || !event.scope) return true;
  if (user.role === 'faculty' && event.section) return store.timetable.some(item => hasFacultyCode(item, user.facultyCode) && norm(item.section) === norm(event.section) && (!event.branch || norm(item.branch) === norm(event.branch)));
  if (event.section) return norm(event.section) === norm(user.section) && (!event.branch || norm(event.branch) === norm(user.branch));
  return Boolean(event.branch && norm(event.branch) === norm(user.branch));
};
const classMatches = (item, user) => norm(item.section) === norm(user.section) && (!item.branch || !user.branch || norm(item.branch) === norm(user.branch));
const hasFacultyCode = (item, facultyCode) => norm(item.facultyCode || item.faculty) === norm(facultyCode);
const sameCourse = (timetableCode, requestedCode) => {
  const targets = String(requestedCode || '').split(/[\/,]/).map(part => norm(part).replace(/[LTP]$/, '')).filter(Boolean);
  return String(timetableCode || '').split(/[\/,]/).some(part => targets.includes(norm(part).replace(/[LTP]$/, '')));
};
const eventOnDate = (event, date) => event.date === date || (event.startDate && event.endDate && date >= event.startDate && date <= event.endDate);
const weekday = date => ['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'][new Date(`${date}T12:00:00`).getDay()];
const dayNamesOrder = day => ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'].indexOf(day);
const isNoTeaching = events => events.some(event => event.noClasses || ['Holiday','Non teaching','MST','EST'].includes(event.type));
const roomCodePattern = /\b[A-Z]{1,5}-?\d{1,4}[A-Z]?\b/g;
function isAcademicTeachingDate(store, date, sessionYear, events) {
  const inTeachingPeriod = (store.teachingPeriods || []).some(period => Number(period.sessionYear) === Number(sessionYear) && date >= period.startDate && date <= period.endDate);
  if (!inTeachingPeriod || isNoTeaching(events)) return false;
  const weekdayName = weekday(date);
  if (weekdayName === 'Saturday' || weekdayName === 'Sunday') return events.some(event => event.type === 'Teaching day' && event.dayOverride);
  return true;
}
function roomScheduleContext(store, date) {
  const parsedDate = new Date(`${date}T12:00:00`);
  const sessionYears = [...new Set(store.timetable.map(item => Number(item.sessionYear)).filter(value => value <= parsedDate.getFullYear()))].sort((a,b) => b-a);
  const sessionYear = sessionYears[0] || parsedDate.getFullYear();
  const events = store.events.filter(event => (!event.scope || event.scope === 'all') && eventOnDate(event, date));
  const day = events.find(event => event.dayOverride)?.dayOverride || weekday(date);
  return { sessionYear, day, scheduleApplies: isAcademicTeachingDate(store, date, sessionYear, events) };
}
function timetableRoomBookings(store, roomCode, date, startTime, endTime) {
  const context = roomScheduleContext(store, date);
  if (!context.scheduleApplies) return [];
  return store.timetable.filter(entry => {
    if (Number(entry.sessionYear) !== context.sessionYear || entry.day !== context.day || !entry.startTime || !entry.endTime || !(entry.startTime < endTime && entry.endTime > startTime)) return false;
    return (String(entry.room || '').toUpperCase().match(roomCodePattern) || []).some(raw => normalizeRoomCode(raw) === roomCode);
  }).map(entry => ({ courseCode: entry.courseCode, subject: entry.subject || entry.courseName || entry.courseCode, section: entry.section, faculty: entry.faculty || entry.facultyCode || '', startTime: entry.startTime, endTime: entry.endTime }));
}
function validRoomRequestRange(date, startTime, endTime) {
  const parsed = new Date(`${date}T12:00:00`);
  return /^\d{4}-\d{2}-\d{2}$/.test(String(date || '')) && !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0,10) === date && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(startTime || '')) && /^([01]\d|2[0-3]):[0-5]\d$/.test(String(endTime || '')) && endTime > startTime;
}
function classesForDate(store, user, date, sessionYear, events) {
  if (!isAcademicTeachingDate(store, date, sessionYear, events)) return [];
  const override = events.find(event => event.dayOverride)?.dayOverride;
  const matchesCalendarUser = user.role === 'faculty' ? item => hasFacultyCode(item, user.facultyCode) : item => classMatches(item, user);
  return store.timetable.filter(item => matchesCalendarUser(item) && Number(item.sessionYear) === Number(sessionYear) && item.day === (override || weekday(date))).sort((a,b) => a.startTime.localeCompare(b.startTime));
}
function sectionDetails(section) {
  const match = String(section || '').toUpperCase().replace(/\s+/g, '').match(/^(\d+)([A-Z]+)(\d+)$/);
  if (!match) return {};
  const year = Number(match[1]);
  const group = Number(match[3]);
  const suffix = year % 100 >= 11 && year % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[year % 10] || 'th');
  return { sectionYear: year, sectionProgram: match[2], sectionGroup: group, sectionLabel: `${year}${suffix} Year · ${match[2]} · Group ${group}` };
}
function withSectionDetails(profile) { return { ...profile, ...sectionDetails(profile.section) }; }

function parseMultipart(buffer, contentType) {
  const boundary = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/i)?.slice(1).find(Boolean);
  if (!boundary) throw new Error('Could not read the upload boundary. Please retry the upload.');
  const delimiter = Buffer.from(`--${boundary}`); const fields = {}; let file = null; let cursor = buffer.indexOf(delimiter);
  while (cursor >= 0) {
    cursor += delimiter.length;
    if (buffer.subarray(cursor, cursor + 2).toString() === '--') break;
    if (buffer.subarray(cursor, cursor + 2).toString() === '\r\n') cursor += 2;
    const headerEnd = buffer.indexOf(Buffer.from('\r\n\r\n'), cursor); if (headerEnd < 0) break;
    const headers = buffer.toString('utf8', cursor, headerEnd); const dataStart = headerEnd + 4; const next = buffer.indexOf(Buffer.from(`\r\n--${boundary}`), dataStart); if (next < 0) break;
    const payload = buffer.subarray(dataStart, next); const disposition = headers.match(/content-disposition:\s*form-data;([^\r\n]+)/i)?.[1] || '';
    const name = disposition.match(/name="([^"]+)"/)?.[1]; const filename = disposition.match(/filename="([^"]*)"/)?.[1];
    if (filename !== undefined) file = { filename, data: payload, mimeType: headers.match(/content-type:\s*([^\r\n]+)/i)?.[1] || 'application/octet-stream' };
    else if (name) fields[name] = payload.toString('utf8');
    cursor = next + 2;
  }
  return { file, fields };
}

router.post('/auth/login', (req, res) => {
  const { collegeId, password } = req.body || {};
  const loginId = String(collegeId || '').trim().toLowerCase();
  let user = demoUsers.find(item => item.collegeId.toLowerCase() === loginId && item.password === password);
  if (!user) {
    const account = readStore().facultyAccounts?.find(item => item.collegeId.toLowerCase() === loginId);
    if (account && verifyPassword(password, account.passwordSalt, account.passwordHash)) {
      const { passwordSalt, passwordHash, ...profile } = account;
      user = profile;
    }
  }
  if (!user) return res.status(401).json({ message: 'The college ID or password is incorrect.' });
  const { password: _password, ...rawProfile } = user;
  const profile = withSectionDetails(rawProfile);
  const token = jwt.sign(profile, process.env.JWT_SECRET || 'local-development-secret', { expiresIn: '8h' });
  res.json({ token, student: profile });
});

router.post('/auth/google', async (req, res) => {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  if (!clientId) return res.status(503).json({ message: 'Google sign-in is not configured yet. Add GOOGLE_CLIENT_ID to backend/.env.' });
  const credential = String(req.body?.credential || '');
  if (!credential) return res.status(400).json({ message: 'Google did not return a sign-in credential.' });
  try {
    const claims = await verifyGoogleIdToken(credential, clientId);
    if (!claims) return res.status(401).json({ message: 'Google could not verify this sign-in. Please try again.' });
    if (!['true', true].includes(claims.email_verified)) return res.status(401).json({ message: 'Use a Google account with a verified email address.' });
    const email = String(claims.email || '').trim().toLowerCase();
    const allowedDomain = String(process.env.COLLEGE_EMAIL_DOMAIN || '').trim().replace(/^@/, '').toLowerCase();
    if (allowedDomain && email.split('@').at(-1) !== allowedDomain) return res.status(403).json({ message: `Sign in with your official @${allowedDomain} college email.` });
    if (allowedDomain && String(claims.hd || '').toLowerCase() !== allowedDomain) return res.status(403).json({ message: `Use a Google Workspace account managed by ${allowedDomain}.` });
    const store = readStore();
    const record = store.students.find(item => item.googleSub === claims.sub || item.collegeEmail?.toLowerCase() === email);
    if (!record) return res.status(403).json({ message: 'Your Google account is verified, but no student record matches this email. Ask an administrator to add you to the student directory.' });
    if (record.googleSub && record.googleSub !== claims.sub) return res.status(403).json({ message: 'This email is already linked to a different Google account. Contact an administrator.' });
    record.googleSub = claims.sub;
    record.collegeEmail = email;
    record.name = String(claims.name || record.name || email.split('@')[0]);
    record.profilePicture = claims.picture || record.profilePicture || '';
    writeStore(store);
    const profile = withSectionDetails({ ...record, role: 'student', email, collegeId: record.collegeId || '' });
    const token = jwt.sign(profile, process.env.JWT_SECRET || 'local-development-secret', { expiresIn: '8h' });
    res.json({ token, student: profile });
  } catch (error) {
    console.error('Google sign-in verification failed:', error.message);
    res.status(502).json({ message: 'Could not contact Google to verify your sign-in. Check your connection and try again.' });
  }
});

router.get('/students/me', requireAuth, (req, res) => res.json({ student: req.student }));
router.get('/students/years', requireAuth, (req, res) => res.json({ years: years(req.student) }));
router.get('/timetable/:year/months', requireAuth, (req, res) => {
  const store = readStore();
  const months = Array.from({ length: 12 }, (_, index) => {
    const month = String(index + 1).padStart(2, '0'); const prefix = `${req.params.year}-${month}`; const count = new Date(Number(req.params.year), index + 1, 0).getDate();
    const hasEvent = store.events.some(event => scopeMatches(event, req.student, store) && (event.date?.startsWith(prefix) || (event.startDate && event.endDate && event.startDate <= `${prefix}-${String(count).padStart(2,'0')}` && event.endDate >= `${prefix}-01`)));
    const userClasses = store.timetable.filter(item => (req.student.role === 'faculty' ? hasFacultyCode(item, req.student.facultyCode) : classMatches(item, req.student)) && Number(item.sessionYear) === Number(req.params.year));
    const hasClass = userClasses.length > 0 && Array.from({ length: count }, (_, dayIndex) => `${prefix}-${String(dayIndex + 1).padStart(2,'0')}`).some(date => {
      const dayEvents = store.events.filter(event => scopeMatches(event, req.student, store) && eventOnDate(event, date));
      const override = dayEvents.find(event => event.dayOverride)?.dayOverride;
      return isAcademicTeachingDate(store, date, req.params.year, dayEvents) && userClasses.some(item => item.day === (override || weekday(date)));
    });
    return { month: index + 1, name: new Date(Number(req.params.year), index, 1).toLocaleString('en', { month: 'long' }), available: hasEvent || hasClass };
  });
  res.json({ months });
});
router.get('/timetable/:year/:month/:date', requireAuth, (req, res) => {
  const store = readStore(); const { date } = req.params;
  const events = store.events.filter(event => scopeMatches(event, req.student, store) && eventOnDate(event, date));
  const classes = classesForDate(store, req.student, date, req.params.year, events);
  res.json({ date, classes, events });
});
router.get('/calendar/:year/:month', requireAuth, (req, res) => {
  const store = readStore(); const year = Number(req.params.year); const month = Number(req.params.month); const count = new Date(year, month, 0).getDate(); const markers = {};
  const monthStart = `${year}-${String(month).padStart(2,'0')}-01`; const monthEnd = `${year}-${String(month).padStart(2,'0')}-${String(count).padStart(2,'0')}`;
  const ranges = store.events.filter(event => event.startDate && event.endDate && scopeMatches(event, req.student, store) && event.startDate <= monthEnd && event.endDate >= monthStart).map(event => ({ id: event.id, type: event.type, title: event.title, startDate: event.startDate < monthStart ? monthStart : event.startDate, endDate: event.endDate > monthEnd ? monthEnd : event.endDate }));
  for (let day = 1; day <= count; day++) {
    const date = `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
    const events = store.events.filter(event => scopeMatches(event, req.student, store) && eventOnDate(event, date));
    const dayEvents = events;
    const hasClass = classesForDate(store, req.student, date, year, dayEvents).length > 0;
    if (events.length || hasClass) markers[day] = [...new Set([...events.map(event => event.type), ...(hasClass ? ['Class'] : [])])];
  }
  res.json({ markers, ranges });
});
router.get('/courses', requireAuth, (_req, res) => res.json({ courses: [{ name: 'MCA', duration: 2 }] }));
router.get('/faculty/classes', requireAuth, role('faculty'), (req, res) => {
  const classes = readStore().timetable.filter(item => hasFacultyCode(item, req.student.facultyCode)).sort((a,b) => dayNamesOrder(a.day) - dayNamesOrder(b.day) || a.startTime.localeCompare(b.startTime));
  res.json({ classes });
});

router.get('/rooms/availability', requireAuth, async (req, res) => {
  if (!mongoReady()) return res.status(503).json({ message: 'MongoDB is not connected. Restart the backend after configuring MONGODB_URI.' });
  const { date, startTime, endTime } = req.query;
  if (!validRoomRequestRange(date, startTime, endTime)) {
    return res.status(400).json({ message: 'Choose a valid date and a time range where the end is after the start.' });
  }
  try {
    const store = readStore();
    const rooms = await Room.find().sort({ level: 1, code: 1 }).lean();
    const { day: dayName, sessionYear, scheduleApplies } = roomScheduleContext(store, date);
    const occupied = new Map();
    if (scheduleApplies) for (const entry of store.timetable) {
      if (Number(entry.sessionYear) !== sessionYear || entry.day !== dayName || !entry.startTime || !entry.endTime || !(entry.startTime < endTime && entry.endTime > startTime)) continue;
      const codes = String(entry.room || '').toUpperCase().match(roomCodePattern) || [];
      for (const rawCode of codes) {
        const code = normalizeRoomCode(rawCode);
        if (!occupied.has(code)) occupied.set(code, []);
        if (!occupied.get(code).some(existing => existing.courseCode === entry.courseCode && existing.section === entry.section && existing.startTime === entry.startTime && existing.endTime === entry.endTime)) {
          occupied.get(code).push({ courseCode: entry.courseCode, subject: entry.subject || entry.courseName || entry.courseCode, section: entry.section, faculty: entry.faculty || entry.facultyCode || '', startTime: entry.startTime, endTime: entry.endTime });
        }
      }
    }
    const approvedRequests = await RoomRequest.find({ status: 'approved', date, startTime: { $lt: endTime }, endTime: { $gt: startTime } }).lean();
    for (const request of approvedRequests) {
      if (!occupied.has(request.roomCode)) occupied.set(request.roomCode, []);
      occupied.get(request.roomCode).push({ courseCode: '', subject: request.purpose, section: '', faculty: request.facultyCode, startTime: request.startTime, endTime: request.endTime, source: 'Room request', requestStatus: request.status });
    }
    const available = []; const busy = [];
    for (const room of rooms) {
      const bookings = occupied.get(room.code) || [];
      (bookings.length ? busy : available).push({ ...room, bookings });
    }
    res.json({ date, startTime, endTime, day: dayName, scheduleApplies, available, busy, total: rooms.length });
  } catch (error) { res.status(500).json({ message: `Could not check room availability: ${error.message}` }); }
});

router.get('/faculty/room-requests', requireAuth, role('faculty'), async (req, res) => {
  if (!mongoReady()) return res.status(503).json({ message: 'MongoDB is not connected.' });
  try {
    const facultyId = String(req.student.collegeId || req.student.email || req.student.name);
    const requests = await RoomRequest.find({ facultyId }).sort({ createdAt: -1 }).limit(50).lean();
    res.json({ requests });
  } catch (error) { res.status(500).json({ message: `Could not load your room requests: ${error.message}` }); }
});

router.post('/faculty/room-requests', requireAuth, role('faculty'), async (req, res) => {
  if (!mongoReady()) return res.status(503).json({ message: 'MongoDB is not connected.' });
  const roomCode = normalizeRoomCode(req.body?.roomCode);
  const { date, startTime, endTime } = req.body || {};
  const purpose = String(req.body?.purpose || '').trim();
  if (!roomCode || !validRoomRequestRange(date, startTime, endTime) || !purpose) return res.status(400).json({ message: 'Room, purpose, date, start time, and end time are required. End time must be later than start time.' });
  try {
    const room = await Room.findOne({ code: roomCode }).lean();
    if (!room) return res.status(404).json({ message: `Room ${roomCode} is not in the classroom directory.` });
    const store = readStore();
    if (timetableRoomBookings(store, roomCode, date, startTime, endTime).length) return res.status(409).json({ message: `Room ${roomCode} is assigned to a class during part of that time. Choose a free interval.` });
    const conflictingRequest = await RoomRequest.findOne({ roomCode, date, status: 'approved', startTime: { $lt: endTime }, endTime: { $gt: startTime } }).lean();
    if (conflictingRequest) return res.status(409).json({ message: `Room ${roomCode} already has an approved request during that time.` });
    const facultyId = String(req.student.collegeId || req.student.email || req.student.name);
    const request = await RoomRequest.create({ roomId: room._id, roomCode, roomName: room.name, date, startTime, endTime, purpose, facultyId, facultyName: req.student.name || facultyId, facultyCode: req.student.facultyCode || '' });
    res.status(201).json({ request, message: 'Room request sent to the administrator.' });
  } catch (error) { res.status(500).json({ message: `Could not submit room request: ${error.message}` }); }
});

router.get('/admin/room-requests', requireAuth, role('admin'), async (_req, res) => {
  if (!mongoReady()) return res.status(503).json({ message: 'MongoDB is not connected.' });
  try { res.json({ requests: await RoomRequest.find().sort({ status: 1, createdAt: -1 }).limit(200).lean() }); }
  catch (error) { res.status(500).json({ message: `Could not load room requests: ${error.message}` }); }
});

router.patch('/admin/room-requests/:id', requireAuth, role('admin'), async (req, res) => {
  if (!mongoReady()) return res.status(503).json({ message: 'MongoDB is not connected.' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid room request.' });
  const status = String(req.body?.status || '').toLowerCase();
  const decisionNote = String(req.body?.decisionNote || '').trim();
  if (!['approved','rejected'].includes(status)) return res.status(400).json({ message: 'Choose approve or reject for this request.' });
  try {
    const request = await RoomRequest.findById(req.params.id);
    if (!request) return res.status(404).json({ message: 'Room request not found.' });
    if (request.status !== 'pending') return res.status(409).json({ message: 'This request has already been reviewed.' });
    if (status === 'approved') {
      const store = readStore();
      if (timetableRoomBookings(store, request.roomCode, request.date, request.startTime, request.endTime).length) return res.status(409).json({ message: `Room ${request.roomCode} now conflicts with a class in the timetable.` });
      const conflict = await RoomRequest.findOne({ _id: { $ne: request._id }, roomCode: request.roomCode, date: request.date, status: 'approved', startTime: { $lt: request.endTime }, endTime: { $gt: request.startTime } }).lean();
      if (conflict) return res.status(409).json({ message: `Room ${request.roomCode} now conflicts with another approved request.` });
    }
    request.status = status;
    request.decisionNote = decisionNote;
    request.decidedBy = req.student.name || req.student.collegeId || 'Administrator';
    request.decidedAt = new Date();
    await request.save();
    res.json({ request: request.toObject() });
  } catch (error) { res.status(500).json({ message: `Could not review room request: ${error.message}` }); }
});

router.get('/admin/uploads', requireAuth, role('admin'), (_req, res) => res.json({ uploads: readStore().uploadedFiles }));
router.get('/admin/rooms', requireAuth, role('admin'), async (_req, res) => {
  if (!mongoReady()) return res.status(503).json({ message: 'MongoDB is not connected. Set MONGODB_URI in backend/.env and restart the backend.' });
  try { res.json({ rooms: await Room.find().sort({ level: 1, code: 1 }).lean() }); }
  catch (error) { res.status(500).json({ message: `Could not load rooms: ${error.message}` }); }
});
router.post('/admin/rooms', requireAuth, role('admin'), async (req, res) => {
  if (!mongoReady()) return res.status(503).json({ message: 'MongoDB is not connected. Set MONGODB_URI in backend/.env and restart the backend.' });
  const code = normalizeRoomCode(req.body?.code);
  const name = String(req.body?.name || '').trim();
  if (!/^[A-Z]{1,5}\d{1,4}[A-Z]?$/.test(code) || !name) return res.status(400).json({ message: 'Enter a room code (such as L302) and room name.' });
  try {
    const room = await Room.create({ code, name, building: String(req.body?.building || '').trim(), level: req.body?.level === '' || req.body?.level == null ? null : Number(req.body.level), sources: ['admin'] });
    res.status(201).json({ room });
  } catch (error) {
    if (error.code === 11000) return res.status(409).json({ message: `Room ${code} already exists.` });
    res.status(400).json({ message: error.message || 'Could not add room.' });
  }
});
router.delete('/admin/rooms/:id', requireAuth, role('admin'), async (req, res) => {
  if (!mongoReady()) return res.status(503).json({ message: 'MongoDB is not connected. Set MONGODB_URI in backend/.env and restart the backend.' });
  if (!mongoose.isValidObjectId(req.params.id)) return res.status(400).json({ message: 'Invalid room record.' });
  try {
    const room = await Room.findByIdAndDelete(req.params.id);
    if (!room) return res.status(404).json({ message: 'Room not found.' });
    res.json({ removed: room.code });
  } catch (error) { res.status(500).json({ message: `Could not remove room: ${error.message}` }); }
});
router.get('/admin/faculty', requireAuth, role('admin'), (_req, res) => res.json({ faculty: readStore().facultyAccounts.map(({ passwordSalt, passwordHash, ...profile }) => profile) }));
router.get('/admin/students', requireAuth, role('admin'), (_req, res) => res.json({ students: readStore().students.map(({ googleSub, ...profile }) => ({ ...profile, linkedToGoogle: Boolean(googleSub) })) }));
router.post('/admin/students', requireAuth, role('admin'), (req, res) => {
  const { collegeEmail, collegeId, name, course, branch, section, admissionYear, courseDuration } = req.body || {};
  const email = String(collegeEmail || '').trim().toLowerCase();
  if (!email || !/^\S+@\S+\.\S+$/.test(email) || !String(section || '').trim() || !Number(admissionYear) || !Number(courseDuration)) return res.status(400).json({ message: 'Enter a valid college email, section, admission year, and course duration.' });
  const store = readStore();
  if (store.students.some(item => item.collegeEmail?.toLowerCase() === email)) return res.status(409).json({ message: 'A student record already exists for this email.' });
  const sectionCode = String(section).trim().toUpperCase().replace(/\s+/g, '');
  const details = sectionDetails(sectionCode);
  const student = { collegeEmail: email, collegeId: String(collegeId || '').trim(), name: String(name || '').trim(), course: String(course || details.sectionProgram || '').trim(), branch: String(branch || details.sectionProgram || '').trim(), section: sectionCode, admissionYear: Number(admissionYear), courseDuration: Number(courseDuration), role: 'student' };
  store.students.push(student); writeStore(store);
  res.status(201).json({ student: { ...student, ...sectionDetails(sectionCode), linkedToGoogle: false } });
});
router.post('/admin/faculty', requireAuth, role('admin'), (req, res) => {
  const { collegeId, name, password, facultyCode } = req.body || {};
  if (![collegeId,name,password,facultyCode].every(value => String(value || '').trim())) return res.status(400).json({ message: 'Faculty ID, name, password, and timetable instructor code are required.' });
  if (String(password).length < 6) return res.status(400).json({ message: 'Use a password with at least six characters.' });
  const store = readStore();
  if (demoUsers.some(user => user.collegeId === collegeId) || store.facultyAccounts.some(user => user.collegeId === collegeId)) return res.status(409).json({ message: 'That faculty ID is already in use.' });
  if (!store.timetable.length) return res.status(409).json({ message: 'Upload the weekly timetable before creating faculty accounts so instructor codes can be verified.' });
  if (store.timetable.length && !store.timetable.some(item => hasFacultyCode(item, facultyCode))) return res.status(422).json({ message: `Instructor code ${facultyCode} was not found in the uploaded timetable.` });
  const passwordSalt = randomBytes(16).toString('hex');
  const account = { collegeId: String(collegeId).trim(), name: String(name).trim(), email: '', role: 'faculty', facultyCode: String(facultyCode).trim().toUpperCase(), passwordSalt, passwordHash: hashPassword(password, passwordSalt) };
  store.facultyAccounts.push(account); writeStore(store);
  const { passwordSalt: _salt, passwordHash: _hash, ...profile } = account;
  res.status(201).json({ faculty: profile });
});
router.post('/admin/uploads', requireAuth, role('admin'), async (req, res) => {
  try {
    const chunks = []; let length = 0;
    for await (const chunk of req) { length += chunk.length; if (length > 20 * 1024 * 1024) return res.status(413).json({ message: 'Files must be smaller than 20 MB.' }); chunks.push(chunk); }
    const { file, fields } = parseMultipart(Buffer.concat(chunks), req.headers['content-type'] || '');
    if (!file?.filename) return res.status(400).json({ message: 'Choose a file to upload.' });
    const kind = fields.kind || 'timetable'; const extension = path.extname(file.filename).toLowerCase();
    const allowed = kind === 'timetable' ? ['.xlsx'] : ['.pdf', '.xlsx'];
    if (!allowed.includes(extension)) return res.status(415).json({ message: kind === 'timetable' ? 'Upload an .xlsx workbook for the class timetable.' : 'Upload a PDF or .xlsx calendar file.' });
    let imported = null;
    if (kind === 'timetable') {
      imported = inspectTimetableWorkbook(file.data);
      if (!imported.timetable.length) return res.status(422).json({ message: 'No class rows were detected. Upload the July–December timetable workbook with branch and section headers.' });
      imported.timetable = imported.timetable.map(item => ({ ...item, sessionYear: Number(fields.sessionYear) || 2026 }));
    }
    const id = randomUUID(); const storedName = `${id}${extension}`; fs.writeFileSync(path.join(uploadsDir, storedName), file.data, { flag: 'wx' });
    const store = readStore();
    if (kind === 'timetable') store.timetable = imported.timetable;
    const record = { id, kind, filename: path.basename(file.filename), storedName, uploadedAt: new Date().toISOString(), uploadedBy: req.student.name, sessionYear: imported ? Number(fields.sessionYear) || 2026 : undefined, importedRows: imported?.timetable.length || 0, sections: imported?.sections || [] };
    store.uploadedFiles.unshift(record); writeStore(store);
    if (kind === 'timetable' && mongoReady()) await syncTimetableRooms(imported.timetable);
    res.status(201).json({ upload: record, sections: record.sections, importedRows: record.importedRows, message: kind === 'timetable' ? `Imported ${record.importedRows} timetable entries from ${record.sections.length} class groups.` : 'Calendar file saved. Add dated events below to place key dates on the student calendar.' });
  } catch (error) { res.status(400).json({ message: error.message || 'Could not process this file.' }); }
});
router.post('/admin/events', requireAuth, role('admin'), createEvent);
router.post('/faculty/events', requireAuth, role('faculty'), createEvent);
function createEvent(req, res) {
  const { title, type, date, startDate, endDate, startTime, endTime, courseCode, section, branch, room } = req.body || {};
  if (!String(title || '').trim() || !(date || startDate)) return res.status(400).json({ message: 'Event title and date are required.' });
  const teacher = req.student.role === 'faculty';
  const store = readStore();
  let teacherClass = null;
  if (teacher) {
    const assignedClasses = store.timetable.filter(item => hasFacultyCode(item, req.student.facultyCode));
    teacherClass = assignedClasses.find(item => norm(item.section) === norm(section || req.student.section) && (!branch || !item.branch || norm(item.branch) === norm(branch)) && sameCourse(item.courseCode, courseCode || req.student.courseCode));
    if (assignedClasses.length && !teacherClass) return res.status(403).json({ message: 'You can publish events only for a course and section assigned to your faculty account.' });
  }
  const event = {
    id: randomUUID(), title: String(title).trim(), type: String(type || (teacher ? 'Quiz' : 'Academic Calendar')),
    ...(date ? { date } : { startDate, endDate: endDate || startDate }),
    ...(startTime ? { startTime } : {}), ...(endTime ? { endTime } : {}),
    ...(courseCode || (teacher && req.student.courseCode) ? { courseCode: courseCode || req.student.courseCode } : {}),
    ...(room ? { room } : {}), ...(teacher ? { section: teacherClass?.section || section || req.student.section, branch: teacherClass?.branch || branch || req.student.branch, scope: 'section', createdBy: req.student.name } : { section: section || '', branch: branch || '', scope: section ? 'section' : branch ? 'branch' : 'all', createdBy: req.student.name }),
  };
  store.events.push(event); writeStore(store); res.status(201).json({ event });
}
router.get('/admin/events', requireAuth, role('admin'), (_req, res) => res.json({ events: readStore().events }));

export default router;

function hashPassword(password, salt) { return scryptSync(String(password), salt, 64).toString('hex'); }
function verifyPassword(password, salt, expected) {
  if (!salt || !expected) return false;
  const actual = scryptSync(String(password || ''), salt, 64); const target = Buffer.from(expected, 'hex');
  return actual.length === target.length && timingSafeEqual(actual, target);
}

async function verifyGoogleIdToken(token, clientId) {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  let header; let claims;
  try { header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8')); claims = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')); }
  catch { return null; }
  if (header.alg !== 'RS256' || !header.kid || !claims.sub) return null;
  if (!googleCertCache.certs[header.kid] || googleCertCache.expiresAt <= Date.now()) {
    const response = await fetch('https://www.googleapis.com/oauth2/v3/certs', { signal: AbortSignal.timeout(8000) });
    if (!response.ok) throw new Error('Google signing certificates are unavailable');
    const payload = await response.json();
    const maxAge = Number(response.headers.get('cache-control')?.match(/max-age=(\d+)/i)?.[1] || 300);
    googleCertCache = { certs: payload.keys.filter(key => key.kid && key.kty === 'RSA' && key.n && key.e).reduce((result, key) => { result[key.kid] = createPublicKey({ key: { kty: 'RSA', n: key.n, e: key.e }, format: 'jwk' }); return result; }, {}), expiresAt: Date.now() + maxAge * 1000 };
  }
  const certificate = googleCertCache.certs[header.kid];
  if (!certificate) return null;
  const audienceMatches = Array.isArray(claims.aud) ? claims.aud.includes(clientId) : claims.aud === clientId;
  const issuerMatches = ['accounts.google.com', 'https://accounts.google.com'].includes(claims.iss);
  if (!audienceMatches || !issuerMatches || Number(claims.exp) <= Math.floor(Date.now() / 1000)) return null;
  const signedContent = Buffer.from(`${parts[0]}.${parts[1]}`);
  const signature = Buffer.from(parts[2], 'base64url');
  if (!verifySignature('RSA-SHA256', signedContent, certificate, signature)) return null;
  return claims;
}
