import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../data');
const dbFile = path.join(root, 'store.json');
export const uploadsDir = path.join(root, 'uploads');

const initialState = {
  timetable: [],
  uploadedFiles: [],
  facultyAccounts: [],
  students: [],
  teachingPeriods: [
    { sessionYear: 2026, startDate: '2026-07-27', endDate: '2026-09-19', source: 'Academic Calendar 2026–27' },
    { sessionYear: 2026, startDate: '2026-10-05', endDate: '2026-11-07', source: 'Academic Calendar 2026–27' },
    { sessionYear: 2026, startDate: '2026-11-16', endDate: '2026-11-28', source: 'Academic Calendar 2026–27' },
  ],
  events: [
    { id:'academic-mst-window', title:'MST examination period', type:'MST', startDate:'2026-09-21', endDate:'2026-10-03', scope:'all', source:'Academic Calendar 2026–27' },
    { id:'academic-est-window', title:'EST examination period', type:'EST', startDate:'2026-12-07', endDate:'2026-12-19', scope:'all', source:'Academic Calendar 2026–27' },
    { id:'academic-evaluation', title:'Assessment / evaluation week', type:'Academic Calendar', startDate:'2026-11-30', endDate:'2026-12-05', noClasses:true, scope:'all', source:'Academic Calendar 2026–27' },
    { id:'diwali-break', title:'Diwali break', type:'Holiday', startDate:'2026-11-09', endDate:'2026-11-13', scope:'all', source:'Academic Calendar 2026–27' },
    { id:'nt-oct-19', title:'Non-teaching day', type:'Non teaching', date:'2026-10-19', scope:'all', source:'Academic Calendar 2026–27' },
    { id:'nt-nov-23', title:'Non-teaching day', type:'Non teaching', date:'2026-11-23', scope:'all', source:'Academic Calendar 2026–27' },
    { id:'monday-timetable-oct-31', title:'Teaching day · Monday timetable in lieu of 19 October', type:'Teaching day', date:'2026-10-31', dayOverride:'Monday', scope:'all', source:'Academic Calendar 2026–27' },
    { id:'monday-timetable-nov-28', title:'Teaching day · Monday timetable in lieu of 23 November', type:'Teaching day', date:'2026-11-28', dayOverride:'Monday', scope:'all', source:'Academic Calendar 2026–27' },
    { id:'est-answer-sheets', title:'EST evaluated answer sheets', type:'Academic Calendar', startDate:'2026-12-20', endDate:'2026-12-21', noClasses:true, scope:'all', source:'Academic Calendar 2026–27' },
    { id:'holiday-janamashtmi', title:'Janamashtmi', type:'Holiday', date:'2026-09-04', scope:'all' },
    { id:'holiday-gandhi', title:'Gandhi Jayanti', type:'Holiday', date:'2026-10-02', scope:'all' },
    { id:'holiday-dussehra', title:'Dussehra', type:'Holiday', date:'2026-10-20', scope:'all' },
    { id:'holiday-balmiki', title:'Maharishi Balmiki Jayanti', type:'Holiday', date:'2026-10-26', scope:'all' },
    { id:'holiday-gurupurab', title:'Gurupurab (Guru Nanak Dev Ji)', type:'Holiday', date:'2026-11-24', scope:'all' },
    { id:'holiday-shaheedi', title:'Shaheedi Diwas (Guru Teg Bahadur Ji)', type:'Holiday', date:'2026-12-14', scope:'all' },
    { id:'mca-mst-1', title:'Natural Language Processing', type:'MST', date:'2026-09-21', startTime:'16:30', endTime:'18:30', courseCode:'MCA214', room:'T105 · T Block', section:'2MCA1', scope:'section', source:'Sample exam timetable' },
    { id:'mca-mst-2', title:'IT Project Management', type:'MST', date:'2026-09-25', startTime:'09:00', endTime:'11:00', courseCode:'MCA303', room:'B302 · B Block', section:'2MCA1', scope:'section', source:'Sample exam timetable' },
    { id:'mca-mst-3', title:'Image and Video Processing', type:'MST', date:'2026-09-28', startTime:'13:00', endTime:'15:00', courseCode:'MCA312', room:'F102 · F Block', section:'2MCA1', scope:'section', source:'Sample exam timetable' },
    { id:'mca-mst-4', title:'Big Data Analytics and Business Intelligence', type:'MST', date:'2026-10-01', startTime:'16:30', endTime:'18:30', courseCode:'MCA203', room:'F201 · F Block', section:'2MCA1', scope:'section', source:'Sample exam timetable' },
    { id:'mca-est-1', title:'IT Project Management', type:'EST', date:'2026-12-08', startTime:'14:00', endTime:'17:00', courseCode:'MCA303', section:'2MCA1', scope:'section', source:'Sample exam timetable' },
    { id:'mca-est-2', title:'Big Data Analytics and Business Intelligence', type:'EST', date:'2026-12-10', startTime:'14:00', endTime:'17:00', courseCode:'MCA203', section:'2MCA1', scope:'section', source:'Sample exam timetable' },
    { id:'mca-est-3', title:'Image and Video Processing', type:'EST', date:'2026-12-16', startTime:'09:00', endTime:'12:00', courseCode:'MCA312', section:'2MCA1', scope:'section', source:'Sample exam timetable' },
    { id:'mca-est-4', title:'Natural Language Processing', type:'EST', date:'2026-12-18', startTime:'09:00', endTime:'12:00', courseCode:'MCA214', section:'2MCA1', scope:'section', source:'Sample exam timetable' },
  ],
};

fs.mkdirSync(uploadsDir, { recursive: true });
if (!fs.existsSync(dbFile)) fs.writeFileSync(dbFile, JSON.stringify(initialState, null, 2));

export function readStore() {
  try {
    const stored = JSON.parse(fs.readFileSync(dbFile, 'utf8'));
    return { ...structuredClone(initialState), ...stored, facultyAccounts: Array.isArray(stored.facultyAccounts) ? stored.facultyAccounts : [], students: Array.isArray(stored.students) ? stored.students : [] };
  }
  catch { return structuredClone(initialState); }
}

export function writeStore(state) { fs.writeFileSync(dbFile, JSON.stringify(state, null, 2)); }
