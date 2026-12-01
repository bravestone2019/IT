import { inflateRawSync } from 'node:zlib';

function unescapeXml(value = '') {
  return value.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}
function attributes(text) {
  const result = {};
  for (const match of text.matchAll(/([\w:.-]+)="([^"]*)"/g)) result[match[1]] = unescapeXml(match[2]);
  return result;
}
function zipEntries(buffer) {
  let eocd = -1;
  for (let index = buffer.length - 22; index >= Math.max(0, buffer.length - 65558); index--) {
    if (buffer.readUInt32LE(index) === 0x06054b50) { eocd = index; break; }
  }
  if (eocd < 0) throw new Error('The uploaded file is not a valid .xlsx workbook.');
  const count = buffer.readUInt16LE(eocd + 10); let cursor = buffer.readUInt32LE(eocd + 16); const entries = new Map(); let totalSize = 0;
  for (let n = 0; n < count; n++) {
    if (buffer.readUInt32LE(cursor) !== 0x02014b50) throw new Error('The Excel workbook has a damaged ZIP directory.');
    const method = buffer.readUInt16LE(cursor + 10); const compressed = buffer.readUInt32LE(cursor + 20); const nameLength = buffer.readUInt16LE(cursor + 28); const extraLength = buffer.readUInt16LE(cursor + 30); const commentLength = buffer.readUInt16LE(cursor + 32); const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer.toString('utf8', cursor + 46, cursor + 46 + nameLength); cursor += 46 + nameLength + extraLength + commentLength;
    const localName = buffer.readUInt16LE(localOffset + 26); const localExtra = buffer.readUInt16LE(localOffset + 28); const dataStart = localOffset + 30 + localName + localExtra; const compressedData = buffer.subarray(dataStart, dataStart + compressed);
    let content;
    if (method === 0) content = compressedData;
    else if (method === 8) content = inflateRawSync(compressedData);
    else continue;
    totalSize += content.length;
    if (totalSize > 50 * 1024 * 1024) throw new Error('The uncompressed workbook exceeds the 50 MB safety limit.');
    entries.set(name, content.toString('utf8'));
  }
  return entries;
}
function columnIndex(reference) {
  let value = 0;
  for (const letter of reference.match(/^[A-Z]+/i)?.[0]?.toUpperCase() || '') value = value * 26 + letter.charCodeAt(0) - 64;
  return value - 1;
}
function decodeSharedStrings(xml = '') {
  return [...xml.matchAll(/<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g)].map(([, body]) => [...body.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(([, text]) => unescapeXml(text)).join(''));
}
function parseSheet(xml, shared) {
  const rows = [];
  for (const [, rawRowAttributes, rowBody] of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
    const rowNumber = attributes(rawRowAttributes).r;
    if (!rowNumber) continue;
    const row = rows[Number(rowNumber) - 1] || [];
    // Excel emits many empty cells as self-closing <c .../> elements. A plain
    // opening-tag/closing-tag regex can start at one of those and consume later
    // cells, assigning their shared-string values to the wrong columns.
    for (const [, rawCellAttributes, selfClosing, body = ''] of rowBody.matchAll(/<c\b([^>]*?)(\/\s*>|>([\s\S]*?)<\/c\s*>)/gi)) {
      const cellReference = attributes(rawCellAttributes).r;
      if (!cellReference) continue;
      const attrs = attributes(rawCellAttributes);
      const val = body.match(/<v>([\s\S]*?)<\/v>/)?.[1];
      const inline = body.match(/<is(?:\s[^>]*)?>([\s\S]*?)<\/is>/)?.[1];
      let value = val === undefined ? '' : unescapeXml(val);
      if (attrs.t === 's' && val !== undefined) value = shared[Number(val)] ?? '';
      else if (attrs.t === 'inlineStr' && inline) value = [...inline.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(([, text]) => unescapeXml(text)).join('');
      else if (attrs.t === 'b') value = value === '1' ? 'TRUE' : 'FALSE';
      row[columnIndex(cellReference)] = value;
    }
    rows[Number(rowNumber) - 1] = row;
  }
  return rows;
}
function parseMergeRanges(xml = '') {
  return [...xml.matchAll(/<mergeCell\b([^>]*)\/?\s*>/gi)].map(([, raw]) => {
    const ref = attributes(raw).ref || '';
    const [start, end = start] = ref.split(':');
    const startMatch = start.match(/^([A-Z]+)(\d+)$/i); const endMatch = end.match(/^([A-Z]+)(\d+)$/i);
    if (!startMatch || !endMatch) return null;
    return { startRow: Number(startMatch[2]), endRow: Number(endMatch[2]), startCol: columnIndex(startMatch[1]) + 1, endCol: columnIndex(endMatch[1]) + 1 };
  }).filter(Boolean);
}
function readWorkbook(buffer) {
  const zip = zipEntries(buffer); const workbook = zip.get('xl/workbook.xml'); const rels = zip.get('xl/_rels/workbook.xml.rels');
  if (!workbook || !rels) throw new Error('Could not read the workbook structure. Please upload an .xlsx file.');
  const targets = {};
  for (const match of rels.matchAll(/<Relationship\b([^>]*)\/?\s*>/g)) { const attr = attributes(match[1]); targets[attr.Id] = attr.Target; }
  const shared = decodeSharedStrings(zip.get('xl/sharedStrings.xml'));
  return [...workbook.matchAll(/<sheet\b([^>]*)\/?\s*>/g)].map(([, raw]) => {
    const attr = attributes(raw); let target = targets[attr['r:id']] || ''; target = target.replace(/^\//, ''); if (!target.startsWith('xl/')) target = `xl/${target}`;
    const xml = zip.get(target) || '';
    return { name: attr.name, rows: parseSheet(xml, shared), merges: parseMergeRanges(xml) };
  });
}
function normalize(value) { return String(value ?? '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
function parseTime(value) {
  const text = String(value ?? '').trim();
  const clock = text.match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*:?[\s]*(AM|PM)?$/i);
  if (clock) { let hour = Number(clock[1]); const suffix = clock[4]?.toUpperCase(); if (suffix === 'PM' && hour < 12) hour += 12; if (suffix === 'AM' && hour === 12) hour = 0; return `${String(hour).padStart(2,'0')}:${clock[2]}`; }
  const serial = Number(text);
  if (Number.isFinite(serial) && serial > 0 && serial < 1) { const mins = Math.round(serial * 1440); return `${String(Math.floor(mins / 60)).padStart(2,'0')}:${String(mins % 60).padStart(2,'0')}`; }
  return null;
}
const dayNames = ['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];

export function inspectTimetableWorkbook(buffer) {
  const worksheets = readWorkbook(buffer); const sections = new Map(); const entries = [];
  for (const sheet of worksheets) {
    const timeHeader = sheet.rows.slice(0, 8).findIndex(row => row?.some(value => /^(HOUR|HOURS|TIME)$/i.test(String(value ?? '').trim())));
    if (timeHeader < 0) continue;
    const timeCol = sheet.rows[timeHeader].findIndex(value => /^(HOUR|HOURS|TIME)$/i.test(String(value ?? '').trim()));
    // Section labels sit above or on the timetable's time-header row. Rows below
    // that header contain numeric time serials and must never be treated as groups.
    const courseHeaderRows = [timeHeader - 2, timeHeader - 1, timeHeader, timeHeader + 1].filter(rowIndex => rowIndex >= 0);
    const groups = new Map();
    for (const rowIndex of courseHeaderRows) {
      for (let col = 0; col < (sheet.rows[rowIndex]?.length || 0); col++) {
        const label = String(sheet.rows[rowIndex][col] ?? '').trim();
        if (!/^\d+\s*[A-Z.]{1,8}\s*\d+\s*[A-Z0-9]*$/i.test(label)) continue;
        const normalized = normalize(label);
        if (normalized.length < 3) continue;
        if (!groups.has(normalized)) groups.set(normalized, { section: normalized, label, col });
      }
    }
    if (!groups.size) continue;
    const periods = [];
    for (let row = timeHeader + 1; row < sheet.rows.length; row++) {
      const startTime = parseTime(sheet.rows[row]?.[timeCol]);
      if (!startTime) continue;
      periods.push({ row, startTime });
    }
    let dayCounter = -1;
    const periodDays = new Map();
    for (const period of periods) {
      if (period.startTime === '08:00') dayCounter++;
      periodDays.set(period.row, dayNames[Math.min(dayCounter, dayNames.length - 1)] || 'Monday');
    }
    const groupsInColumnOrder = [...groups.values()].sort((a, b) => a.col - b.col);
    const valueAt = (rowIndex, columnIndex) => String(sheet.rows[rowIndex]?.[columnIndex] ?? '').trim();
    const mergeFor = (rowIndex, columnIndex) => sheet.merges
      .filter(range => range.startRow === rowIndex + 1 && range.startCol <= columnIndex + 1 && range.endCol >= columnIndex + 1)
      .sort((a, b) => (a.endCol - a.startCol) - (b.endCol - b.startCol))[0];
    const courseFor = (rowIndex, group) => {
      const merge = mergeFor(rowIndex, group.col);
      const startCol = merge?.startCol ?? group.col + 1;
      const endCol = merge?.endCol ?? group.col + 1;
      const code = valueAt(rowIndex, startCol - 1);
      const covered = groupsInColumnOrder.filter(item => item.col + 1 >= startCol && item.col + 1 <= endCol);
      const groupIndex = Math.max(0, covered.findIndex(item => item.section === group.section));
      return { code, startCol, endCol, covered: covered.length || 1, groupIndex };
    };
    // The PG timetable merges cells across one or more section columns. When a
    // merged cell lists parallel courses/rooms/teachers separated by '/', map
    // each listed item to its corresponding consecutive section group.
    const parallelPart = (value, index, count) => {
      const parts = String(value ?? '').split('/').map(part => part.trim()).filter(Boolean);
      if (parts.length < 2 || count < parts.length) return String(value ?? '').trim();
      return parts[Math.min(parts.length - 1, Math.floor(index * parts.length / count))];
    };
    const rowValues = (rowIndex, startCol, endCol) => {
      const values = [];
      for (let col = startCol; col <= endCol; col++) {
        const value = valueAt(rowIndex, col - 1);
        if (value) values.push({ col, value });
      }
      return values;
    };
    const isRoom = value => /\d|\(|\)|ROOM TO BE CONFIRMED/i.test(value);
    const isInitials = value => /^[A-Z]{2,5}(?:-[A-Z]{2,5})?(?:\/[A-Z]{2,5}(?:-[A-Z]{2,5})?)*$/i.test(value) && !/^(LAB|SUB|ROOM|TRUE|FALSE|X)$/i.test(value);
    const metadataFor = (rowIndex, range, group) => {
      const values = rowValues(rowIndex, range.startCol, range.endCol);
      const groupColumn = group.col + 1;
      const rooms = values.filter(item => isRoom(item.value)).sort((a, b) => Math.abs(a.col - groupColumn) - Math.abs(b.col - groupColumn));
      const faculty = values.filter(item => isInitials(item.value)).sort((a, b) => Math.abs(a.col - groupColumn) - Math.abs(b.col - groupColumn));
      return { room: rooms[0]?.value || '', faculty: faculty[0]?.value || '' };
    };
    for (const group of groups.values()) {
      if (!group.branch) {
        const rowBranch = sheet.rows[2] || [];
        let branch = '';
        for (let col = group.col; col >= 0 && !branch; col--) {
          const candidate = String(rowBranch[col] ?? '').trim();
          if (candidate && !/^BRANCH$/i.test(candidate) && !/^\d+\s*[A-Z]/i.test(candidate)) branch = candidate;
        }
        if (/MCA/i.test(group.section)) branch = 'MCA';
        group.branch = branch || sheet.name;
      }
      const groupKey = `${normalize(group.branch)}|${group.section}`;
      if (!sections.has(groupKey)) sections.set(groupKey, { section: group.section, label: group.label, branch: group.branch, sheet: sheet.name });
      for (let index = 0; index < periods.length; index++) {
        const period = periods[index];
        const current = courseFor(period.row, group);
        if (!current.code || /^(LAB|SUB|TRUE|FALSE|X|-)$/i.test(current.code)) continue;
        let durationSlots = 1; let facultyRow = period.row + 1;
        // A following HOUR row containing LAB is a continuation slot, not a
        // separate class; include its 50 minutes and read the teacher beneath it.
        while (index + durationSlots < periods.length && periodDays.get(periods[index + durationSlots].row) === periodDays.get(period.row)) {
          const continuation = courseFor(periods[index + durationSlots].row, group).code;
          if (!/^LAB$/i.test(continuation)) break;
          durationSlots++;
          facultyRow = periods[index + durationSlots - 1].row + 1;
        }
        const startCol = current.startCol; const endCol = current.endCol;
        const roomValue = metadataFor(period.row + 1, { startCol, endCol }, group).room;
        const details = metadataFor(facultyRow, { startCol, endCol }, group);
        const courseCode = parallelPart(current.code, current.groupIndex, current.covered).toUpperCase();
        const room = parallelPart(roomValue, current.groupIndex, current.covered) || 'Room to be confirmed';
        const faculty = parallelPart(details.faculty, current.groupIndex, current.covered).toUpperCase();
        const endTime = addMinutes(period.startTime, 50 * durationSlots);
        entries.push({ section: group.section, branch: group.branch, sheet: sheet.name, day: periodDays.get(period.row), startTime: period.startTime, endTime, courseCode, subject: courseCode, room, faculty, facultyCode: faculty });
      }
    }
  }
  const unique = new Map();
  for (const item of entries) unique.set([item.branch,item.section,item.day,item.startTime,item.courseCode].join('|'), item);
  return { sections: [...sections.values()], timetable: [...unique.values()] };
}
function addMinutes(time, minutes) { const [hour, minute] = time.split(':').map(Number); const sum = hour * 60 + minute + minutes; return `${String(Math.floor(sum / 60) % 24).padStart(2,'0')}:${String(sum % 60).padStart(2,'0')}`; }
