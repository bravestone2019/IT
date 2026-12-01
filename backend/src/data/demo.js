export const demoStudent = {
  collegeId: '2025010011',
  password: 'demo123',
  name: 'Animesh Dung Dung',
  email: 'animesh@thapar.edu',
  course: 'MCA',
  branch: 'MCA',
  section: '2MCA1',
  academicYear: 2,
  admissionYear: 2025,
  courseDuration: 2,
};

export const demoUsers = [
  { ...demoStudent, role: 'student' },
  { collegeId: 'admin', password: 'admin123', name: 'Timetable Admin', email: 'admin@thapar.edu', role: 'admin' },
  { collegeId: 'faculty1', password: 'faculty123', name: 'Faculty KUC', email: 'faculty@thapar.edu', role: 'faculty', facultyCode: 'KUC', branch: 'MCA', section: '2MCA1', courseCode: 'MCA214' },
];

export const demoClasses = [
  { date: '2026-11-30', startTime: '09:00', endTime: '10:00', subject: 'Data Structures & Algorithms', faculty: 'Dr. Sharma', room: 'Room 201 · Academic Block' },
  { date: '2026-11-30', startTime: '10:15', endTime: '11:15', subject: 'Database Management Systems', faculty: 'Prof. Kaur', room: 'Room 104 · Block C' },
  { date: '2026-11-30', startTime: '13:00', endTime: '14:00', subject: 'Software Engineering', faculty: 'Dr. Mehta', room: 'Room 305 · Academic Block' },
  { date: '2026-11-05', startTime: '11:00', endTime: '12:00', subject: 'Computer Networks', faculty: 'Prof. Singh', room: 'Room 108 · Block B' },
];
