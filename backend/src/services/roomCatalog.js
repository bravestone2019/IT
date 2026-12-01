import Room from '../models/Room.js';
import { readStore } from './persistence.js';

const imageRooms = [
  ['L001','PG Activity Space I',0], ['L002','Gaming and Animation Lab',0], ['L003','Language Technologies and Machine Learning Research Lab',0],
  ['L004','Data Structures and Algorithms Lab I',0], ['L005','Data Structures and Algorithms Lab II',0], ['L006','Motion Capture Lab',0],
  ['L007','Programming Lab I',0], ['L008','Programming Lab II',0], ['L009','Machine Learning Lab',0], ['L010','Programming Lab III',0], ['L011','Programming Lab IV',0], ['L012','Admin',0],
  ['L101','Engineering Design Lab I',1], ['L102','Network Systems Lab I',1], ['L103','Network Systems Lab II',1], ['L104','Software Engineering Lab I',1], ['L105','Software Engineering Lab II',1], ['L106','General Computing Lab I',1], ['L107','General Computing Lab II',1], ['L108','Lab Staff CSED',1], ['L109','Meeting Room CITM',1], ['L110','IT Support Team',1], ['L115','Data Centre',1],
  ['L201','System Software Lab I',2], ['L202','System Software Lab II',2], ['L203','Office CSED',2], ['L204','Associate Head CSED',2], ['L205','Associate Head CSED',2], ['L206','Database Management System Lab I',2], ['L207','Database Management System Lab II',2], ['L208','Programming Lab V',2], ['L209','Engineering Design Lab II',2], ['L211','Program Manager',2], ['L212','Head CSED',2],
  ['L301','Cyber and Information Security Research Lab',3], ['L302','Cloud and IoT Research Lab',3], ['L306','Smart Cities Research Lab',3], ['L307','Artificial Intelligence Lab',3], ['L308','Data Science Lab',3], ['L312','High Performance Computing Lab',3], ['L313','PG Research Lab',3], ['L314','Board Room, CSED',3], ['L315','Autonomous Robotics Research Lab',3],
  ['L401','Embedded Systems Lab I',4], ['L402','Embedded Systems Lab II',4], ['L403','Computer Vision Research Lab',4], ['L404','Doctoral Research Lab I',4], ['L405','Doctoral Research Lab II',4], ['L406','Doctoral Research Lab III',4], ['L407','Doctoral Research Lab IV',4], ['L408','Information Security Lab I',4], ['L409','Information Security Lab II',4], ['L410','PG Activity Space II',4], ['L429','Computer Graphics Lab II',4], ['L430','Computer Graphics Lab I',4],
  ['L501','Software Design Lab',5], ['L531','Computational Intelligence Research Lab',5],
];

function excelRooms(entries = readStore().timetable) {
  const codes = new Map();
  for (const entry of entries) {
    const raw = String(entry.room || '').trim().toUpperCase();
    if (!raw || /^(?:0|---+|\?|ROOM TO BE CONFIRMED|TBA|NA|N\/A)$/.test(raw)) continue;
    for (const match of raw.matchAll(/\b[A-Z]{1,5}-?\d{1,4}[A-Z]?\b/g)) {
      const code = match[0].replace(/-/g, '');
      if (!codes.has(code)) codes.set(code, new Set());
      codes.get(code).add(raw);
    }
  }
  return [...codes].map(([code, aliases]) => ({ code, name: code, building: '', level: null, aliases: [...aliases].slice(0, 20), sources: ['timetable'] }));
}

export async function seedRoomCatalog() {
  if (await Room.estimatedDocumentCount()) return;
  const fromImage = imageRooms.map(([code,name,level]) => ({ code, name, building: 'CSED', level, sources: ['directory-photo'] }));
  const merged = new Map(fromImage.map(room => [room.code, room]));
  for (const room of excelRooms()) {
    const prior = merged.get(room.code);
    if (prior) prior.aliases = [...new Set([...(prior.aliases || []), ...room.aliases])].slice(0,20);
    else merged.set(room.code, room);
  }
  await Room.insertMany([...merged.values()], { ordered: false });
}

export async function syncTimetableRooms(entries) {
  const imageCodes = new Set(imageRooms.map(([code]) => code));
  const records = excelRooms(entries).filter(room => !imageCodes.has(room.code));
  if (!records.length) return;
  await Room.bulkWrite(records.map(room => ({ updateOne: { filter: { code: room.code }, update: { $setOnInsert: room }, upsert: true } })), { ordered: false });
}

export function normalizeRoomCode(value) { return String(value || '').trim().toUpperCase().replace(/\s+/g, '').replace(/-/g, ''); }
