import React, { useCallback, useEffect, useMemo, useState } from 'react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000/api';
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const weekDays = ['Mon','Tue','Wed','Thu','Fri','Sat','Sun'];
const sectionAcademicLabel = student => {
  if (student.sectionLabel) return student.sectionLabel;
  const parts = String(student.section || '').toUpperCase().replace(/\s+/g, '').match(/^(\d+)([A-Z]+)(\d+)$/);
  if (!parts) return student.section || '';
  const year = Number(parts[1]); const suffix = year % 100 >= 11 && year % 100 <= 13 ? 'th' : ({ 1: 'st', 2: 'nd', 3: 'rd' }[year % 10] || 'th');
  return `${year}${suffix} Year · ${parts[2]} · Group ${Number(parts[3])}`;
};

async function request(path, options = {}) {
  const token = localStorage.getItem('tt-token');
  const isFormData = options.body instanceof FormData;
  const response = await fetch(`${API}${path}`, { ...options, headers: { ...(!isFormData ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Something went wrong.');
  return data;
}

function Brand({ compact = false }) { return <div className={`brand ${compact ? 'brand-compact' : ''}`}><img className="brand-logo" src="/images/ti-logo.png" alt="Thapar Institute of Engineering & Technology" />{!compact && <span className="brand-name">Thapar Institute of Engineering &amp; Technology<span>Timetable Portal</span></span>}</div>; }
function ProfileAvatar({ student, className }) { const initial = (student?.name || student?.email || 'A').slice(0, 1).toUpperCase(); return <span className={`${className} avatar-photo`}>{student?.profilePicture && <img src={student.profilePicture} alt="" referrerPolicy="no-referrer" onError={event => { event.currentTarget.style.display = 'none'; event.currentTarget.nextElementSibling.style.display = 'grid'; }} />}<span className="avatar-fallback" style={{ display: student?.profilePicture ? 'none' : 'grid' }}>{initial}</span></span>; }

export default function App() {
  const [student, setStudent] = useState(() => { try { return JSON.parse(localStorage.getItem('tt-student')); } catch { return null; } });
  const [screen, setScreen] = useState(() => { try { const saved = JSON.parse(localStorage.getItem('tt-student')); return saved?.role === 'admin' ? 'admin' : saved?.role === 'faculty' ? 'faculty-calendar' : 'years'; } catch { return 'years'; } });
  const [year, setYear] = useState(new Date().getFullYear());
  const [month, setMonth] = useState(new Date().getMonth());
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [years, setYears] = useState([]);
  const [monthAvailability, setMonthAvailability] = useState([]);
  const [classes, setClasses] = useState([]);
  const [calendarEvents, setCalendarEvents] = useState([]);
  const [calendarMarkers, setCalendarMarkers] = useState({});
  const [loginError, setLoginError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (student && !['student','faculty','admin'].includes(student.role)) { localStorage.removeItem('tt-token'); localStorage.removeItem('tt-student'); setStudent(null); }
  }, []);
  useEffect(() => { if (student?.role === 'student') request('/students/years').then(data => setYears(data.years)).catch(() => setYears([])); }, [student]);
  useEffect(() => { if (student && screen === 'months') request(`/timetable/${year}/months`).then(data => setMonthAvailability(data.months)).catch(() => setMonthAvailability([])); }, [student, screen, year]);
  useEffect(() => {
    if (!student || !['calendar','faculty-calendar'].includes(screen)) return;
    const dateString = `${year}-${String(month + 1).padStart(2, '0')}-${String(selectedDate.getDate()).padStart(2, '0')}`;
    request(`/timetable/${year}/${month + 1}/${dateString}`).then(data => { setClasses(data.classes || []); setCalendarEvents(data.events || []); }).catch(() => { setClasses([]); setCalendarEvents([]); });
  }, [student, screen, year, month, selectedDate]);
  useEffect(() => { if (['student','faculty'].includes(student?.role) && ['calendar','faculty-calendar'].includes(screen)) request(`/calendar/${year}/${month + 1}`).then(data => setCalendarMarkers(data.markers || {})).catch(() => setCalendarMarkers({})); }, [student, screen, year, month]);

  async function handleLogin(event) {
    event.preventDefault(); setLoginError(''); setLoading(true);
    const form = new FormData(event.currentTarget);
    try {
      const data = await request('/auth/login', { method: 'POST', body: JSON.stringify({ collegeId: form.get('collegeId'), password: form.get('password') }) });
      localStorage.setItem('tt-token', data.token); localStorage.setItem('tt-student', JSON.stringify(data.student)); setStudent(data.student); setScreen(data.student.role === 'admin' ? 'admin' : data.student.role === 'faculty' ? 'faculty-calendar' : 'years');
    } catch (error) { setLoginError(error.message); }
    finally { setLoading(false); }
  }
  const handleGoogleCredential = useCallback(async credential => {
    setLoginError(''); setLoading(true);
    try {
      const data = await request('/auth/google', { method: 'POST', body: JSON.stringify({ credential }) });
      localStorage.setItem('tt-token', data.token); localStorage.setItem('tt-student', JSON.stringify(data.student)); setStudent(data.student); setScreen('years');
    } catch (error) { setLoginError(error.message); }
    finally { setLoading(false); }
  }, []);
  function logout() { localStorage.removeItem('tt-token'); localStorage.removeItem('tt-student'); setStudent(null); setScreen('years'); }
  function chooseMonth(index) { setMonth(index); setSelectedDate(new Date(year, index, 1)); setScreen('calendar'); }
  function changeMonth(delta) { const next = new Date(year, month + delta, 1); setYear(next.getFullYear()); setMonth(next.getMonth()); setSelectedDate(next); }

  if (!student) return <Login onSubmit={handleLogin} onGoogleCredential={handleGoogleCredential} error={loginError} loading={loading} />;
  const admin = student.role === 'admin'; const faculty = student.role === 'faculty';
  return <div className="site-layout">
    <aside className="sidebar">
      <Brand />
      <div className="side-label">{admin ? 'ADMIN WORKSPACE' : faculty ? 'FACULTY WORKSPACE' : 'STUDENT WORKSPACE'}</div>
      {admin ? <button className={`side-link ${screen === 'admin' ? 'active' : ''}`} onClick={() => setScreen('admin')}><span className="nav-icon">▦</span>Manage timetable</button> : faculty ? <><button className={`side-link ${screen === 'faculty' ? 'active' : ''}`} onClick={() => setScreen('faculty')}><span className="nav-icon">▦</span>My timetable</button><button className={`side-link ${screen === 'faculty-calendar' ? 'active' : ''}`} onClick={() => setScreen('faculty-calendar')}><span className="nav-icon">▣</span>Calendar</button><button className={`side-link ${screen === 'rooms' ? 'active' : ''}`} onClick={() => setScreen('rooms')}><span className="nav-icon">⌂</span>Free rooms</button></> : <><button className={`side-link ${screen === 'years' ? 'active' : ''}`} onClick={() => setScreen('years')}><span className="nav-icon">▦</span>Academic years</button><button className={`side-link ${screen === 'months' ? 'active' : ''}`} onClick={() => setScreen('months')}><span className="nav-icon">▣</span>Monthly view</button><button className={`side-link ${screen === 'rooms' ? 'active' : ''}`} onClick={() => setScreen('rooms')}><span className="nav-icon">⌂</span>Free rooms</button></>}
      <div className="sidebar-bottom"><div className="support-card"><span className="support-icon">✦</span><b>{admin ? 'Administrator' : faculty ? 'Faculty access' : 'Need help?'}</b><p>{admin ? 'Upload source schedules and manage academic dates.' : faculty ? 'Publish quizzes and lab evaluations for your class.' : 'Contact the academic office for timetable support.'}</p></div><div className="profile"><ProfileAvatar student={student} className="profile-avatar" /><div className="profile-text"><b>{student.name}</b><span>{student.role === 'student' ? sectionAcademicLabel(student) : student.role}</span></div><button className="logout" onClick={logout} title="Log out">↪</button></div></div>
    </aside>
    <main className="main-content">
      <header className="topbar"><div className="breadcrumb">{admin ? 'Admin Portal' : faculty ? 'Faculty Portal' : 'Student Portal'} <span>/</span> <b>{admin ? 'Manage timetable' : screen === 'rooms' ? 'Free rooms' : faculty ? screen === 'faculty-calendar' ? 'Calendar' : 'My timetable' : screen === 'years' ? 'Academic years' : screen === 'months' ? `${year}–${year + 1}` : `${MONTHS[month]} ${year}`}</b></div><div className="top-actions"><span className="today-label">{new Date().toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</span><ProfileAvatar student={student} className="top-avatar" /></div></header>
      <div className="content-wrap">
        {admin && screen === 'admin' && <AdminPanel />}
        {['student','faculty'].includes(student.role) && screen === 'rooms' && <RoomsAvailability canRequest={faculty} />}
        {faculty && screen === 'faculty' && <FacultyPanel student={student} />}
        {faculty && screen === 'faculty-calendar' && <CalendarView year={year} month={month} selectedDate={selectedDate} classes={classes} events={calendarEvents} markers={calendarMarkers} showBack backLabel="Faculty overview" onBack={() => setScreen('faculty')} onSelect={setSelectedDate} onChangeMonth={changeMonth} />}
        {screen === 'years' && <YearsView student={student} years={years} onChoose={(value) => { setYear(value); setScreen('months'); }} />}
        {screen === 'months' && <MonthsView year={year} availability={monthAvailability} onBack={() => setScreen('years')} onChoose={chooseMonth} />}
        {screen === 'calendar' && <CalendarView year={year} month={month} selectedDate={selectedDate} classes={classes} events={calendarEvents} markers={calendarMarkers} showBack backLabel="Back to months" onBack={() => setScreen('months')} onSelect={setSelectedDate} onChangeMonth={changeMonth} />}
      </div>
    </main>
  </div>;
}

function Login({ onSubmit, onGoogleCredential, error, loading }) {
  const clientId = import.meta.env.VITE_GOOGLE_CLIENT_ID;
  const [googleReady, setGoogleReady] = useState(false);
  const [googleError, setGoogleError] = useState('');
  useEffect(() => {
    if (!clientId) return;
    let cancelled = false;
    const initializeGoogle = () => {
      if (cancelled || !window.google?.accounts?.id) return;
      window.google.accounts.id.initialize({ client_id: clientId, callback: result => onGoogleCredential(result.credential) });
      setGoogleReady(true);
    };
    let script = document.querySelector('script[data-google-identity]');
    if (!script) { script = document.createElement('script'); script.src = 'https://accounts.google.com/gsi/client'; script.async = true; script.defer = true; script.dataset.googleIdentity = 'true'; document.head.appendChild(script); }
    script.addEventListener('load', initializeGoogle);
    initializeGoogle();
    return () => { cancelled = true; script.removeEventListener('load', initializeGoogle); };
  }, [clientId, onGoogleCredential]);
  function startGoogleSignIn() {
    setGoogleError('');
    if (!window.google?.accounts?.id) { setGoogleError('Google sign-in is still loading. Please try again in a moment.'); return; }
    window.google.accounts.id.prompt(notification => {
      if (notification.isNotDisplayed?.() || notification.isSkippedMoment?.()) setGoogleError('Google could not open the sign-in prompt. Check your browser pop-up settings and authorized site URL.');
    });
  }
  return <main className="login-page"><div className="login-photo" /><section className="login-panel"><Brand /><div className="login-copy"><div className="overline">THAPAR STUDENT PORTAL</div><h1>Your schedule,<br /><span>all in one place.</span></h1><p>Sign in with your official college Google account to load your academic profile and timetable.</p></div><div className="google-login"><button type="button" className="google-signin-button" onClick={startGoogleSignIn} disabled={!clientId || !googleReady || loading}><span className="google-icon-wrap"><img src="/images/google-symbol.png" alt="" /></span><span>Sign in with Google</span></button><div className="google-domain-note">Only @thapar.edu accounts can sign in.</div>{!clientId && <div className="google-setup-note">Add the Google Client ID to frontend/.env and restart Vite.</div>}{googleError && <div className="google-setup-note">{googleError}</div>}</div><div className="login-divider-spacer" aria-hidden="true" /><div className="login-divider"><span>or use demo login</span></div><form className="login-form" onSubmit={onSubmit}><label htmlFor="collegeId">College ID</label><input id="collegeId" name="collegeId" placeholder="Enter your college ID" required /><label htmlFor="password">Password</label><input id="password" name="password" type="password" placeholder="Enter your password" required /><div className="login-error">{error}</div><button className="button-primary login-submit" disabled={loading}>{loading ? 'Signing in…' : 'Sign in'}<span>→</span></button></form><div className="login-note"><span className="lock">◇</span> Google verifies your identity; the student directory provides your academic profile.</div><div className="demo-accounts"><b>Demo accounts</b><span>Student: 2025010011 / demo123</span><span>Faculty: faculty1 / faculty123</span><span>Admin: admin / admin123</span></div><div className="login-campus">Thapar Institute of Engineering &amp; Technology · Patiala</div></section></main>;
}

function AdminPanel() {
  const [kind, setKind] = useState('timetable'); const [uploads, setUploads] = useState([]); const [events, setEvents] = useState([]); const [faculty, setFaculty] = useState([]); const [students, setStudents] = useState([]); const [rooms, setRooms] = useState([]); const [roomRequests, setRoomRequests] = useState([]); const [message, setMessage] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const refresh = () => { request('/admin/uploads').then(data => setUploads(data.uploads || [])).catch(() => {}); request('/admin/events').then(data => setEvents(data.events || [])).catch(() => {}); request('/admin/faculty').then(data => setFaculty(data.faculty || [])).catch(() => {}); request('/admin/students').then(data => setStudents(data.students || [])).catch(() => {}); request('/admin/rooms').then(data => { setRooms(data.rooms || []); setError(''); }).catch(e => { setRooms([]); setError(e.message); }); request('/admin/room-requests').then(data => setRoomRequests(data.requests || [])).catch(e => setError(e.message)); };
  useEffect(refresh, []);
  async function uploadFile(event) { event.preventDefault(); const formElement = event.currentTarget; setBusy(true); setError(''); setMessage(''); const form = new FormData(formElement); form.set('kind', kind); try { const result = await request('/admin/uploads', { method: 'POST', body: form }); setMessage(result.message); refresh(); formElement.reset(); } catch (e) { setError(e.message); } finally { setBusy(false); } }
  async function addEvent(event) { event.preventDefault(); const formElement = event.currentTarget; setError(''); setMessage(''); const form = new FormData(formElement); const payload = Object.fromEntries(form.entries()); try { await request('/admin/events', { method: 'POST', body: JSON.stringify(payload) }); setMessage('Calendar event added.'); formElement.reset(); refresh(); } catch (e) { setError(e.message); } }
  async function addFaculty(event) { event.preventDefault(); const formElement = event.currentTarget; setError(''); setMessage(''); const form = new FormData(formElement); const payload = Object.fromEntries(form.entries()); try { await request('/admin/faculty', { method: 'POST', body: JSON.stringify(payload) }); setMessage('Faculty login created.'); formElement.reset(); refresh(); } catch (e) { setError(e.message); } }
  async function addStudent(event) { event.preventDefault(); const formElement = event.currentTarget; setError(''); setMessage(''); const form = new FormData(formElement); const payload = Object.fromEntries(form.entries()); try { const result = await request('/admin/students', { method: 'POST', body: JSON.stringify(payload) }); setMessage(`Student added: ${result.student.collegeEmail} → ${result.student.sectionLabel || result.student.section}.`); formElement.reset(); refresh(); } catch (e) { setError(e.message); } }
  async function addRoom(event) { event.preventDefault(); const formElement = event.currentTarget; setError(''); setMessage(''); const payload = Object.fromEntries(new FormData(formElement).entries()); try { const result = await request('/admin/rooms', { method: 'POST', body: JSON.stringify(payload) }); setMessage(`Room ${result.room.code} added.`); formElement.reset(); refresh(); } catch (e) { setError(e.message); } }
  async function removeRoom(room) { if (!window.confirm(`Remove room ${room.code} · ${room.name}?`)) return; setError(''); setMessage(''); try { await request(`/admin/rooms/${room._id}`, { method: 'DELETE' }); setMessage(`Room ${room.code} removed.`); refresh(); } catch (e) { setError(e.message); } }
  async function reviewRoomRequest(roomRequest, status) { setError(''); setMessage(''); try { await request(`/admin/room-requests/${roomRequest._id}`, { method: 'PATCH', body: JSON.stringify({ status }) }); setMessage(`Request for ${roomRequest.roomCode} ${status}.`); refresh(); } catch (e) { setError(e.message); } }
  return <>
    <div className="manage-heading"><div><div className="overline">ADMINISTRATION</div><h1>Timetable &amp; calendar</h1><p>Import branch schedules, publish university dates, and manage exam events.</p></div><span className="role-badge">ADMIN</span></div>
    <div className="admin-grid">
      <section className="manage-card"><div className="manage-card-title"><span className="manage-icon">↑</span><div><h2>Upload source file</h2><p>Class timetables are matched to the branch and section headers in the workbook.</p></div></div><form className="data-form" onSubmit={uploadFile}><label>File type<select value={kind} onChange={e => setKind(e.target.value)}><option value="timetable">Weekly class timetable (.xlsx)</option><option value="academic-calendar">Academic calendar (.pdf or .xlsx)</option><option value="exam-schedule">MST / EST exam schedule (.pdf or .xlsx)</option></select></label>{kind==='timetable'&&<label>Timetable session start year<input name="sessionYear" type="number" min="2020" max="2100" defaultValue="2026" required /></label>}<label className="file-picker">Choose file<input name="file" type="file" accept={kind === 'timetable' ? '.xlsx' : '.pdf,.xlsx'} required /><span>Select a file from your computer.</span></label><button className="button-primary" disabled={busy}>{busy ? 'Uploading…' : 'Upload and import'}<span>→</span></button></form><p className="form-hint">Academic calendar PDFs are saved as references. Add their dated events with the event form.</p></section>
      <section className="manage-card"><div className="manage-card-title"><span className="manage-icon">＋</span><div><h2>Add calendar event</h2><p>Add an academic date, holiday, MST, EST, or date range.</p></div></div><form className="data-form" onSubmit={addEvent}><label>Event title<input name="title" placeholder="e.g. MST examination period" required /></label><div className="form-row"><label>Category<select name="type"><option>Academic Calendar</option><option>MST</option><option>EST</option><option>Holiday</option><option>Non teaching</option><option>Teaching day</option></select></label><label>Start date<input name="startDate" type="date" required /></label><label>End date (optional)<input name="endDate" type="date" /></label></div><div className="form-row"><label>Branch (optional)<input name="branch" placeholder="e.g. MCA" /></label><label>Section (optional)<input name="section" placeholder="e.g. 2MCA1" /></label></div><button className="button-primary">Add to calendar<span>→</span></button></form></section>
    </div>
    {(message || error) && <div className={`notice ${error ? 'notice-error' : ''}`}>{error || message}</div>}
    <section className="manage-card room-manager"><div className="list-heading"><h2>Classroom directory</h2><span>{rooms.length}</span></div><p className="form-hint">MongoDB catalog seeded from the CSED directory photo and uploaded timetable Excel. Room changes are admin-only.</p><form className="data-form room-form" onSubmit={addRoom}><div className="form-row"><label>Room code<input name="code" placeholder="e.g. L302" required /></label><label>Room name<input name="name" placeholder="e.g. Cloud and IoT Research Lab" required /></label><label>Building<input name="building" placeholder="Optional" /></label><label>Level<input name="level" type="number" min="0" max="99" placeholder="Optional" /></label></div><button className="button-primary">Add room<span>→</span></button></form><div className="room-list">{rooms.map(room=><div className="upload-row room-row" key={room._id}><span className="file-icon">{room.level == null ? 'RM' : `L${room.level}`}</span><div><b>{room.code} · {room.name}</b><small>{room.building || 'Building not set'}{room.sources?.includes('timetable') ? ' · Excel' : room.sources?.includes('directory-photo') ? ' · Directory photo' : ''}</small></div><button className="room-remove" onClick={() => removeRoom(room)}>Remove</button></div>)}</div>{!rooms.length&&<p className="empty-note">No rooms loaded. Connect MongoDB with MONGODB_URI in backend/.env.</p>}</section>
    <section className="manage-card room-request-inbox"><div className="list-heading"><div><h2>Faculty room requests</h2><p className="form-hint">Review requests for rooms and time slots. Approval reserves the room and removes it from free-room results.</p></div><span>{roomRequests.filter(item=>item.status==='pending').length} pending</span></div>{roomRequests.length ? <div className="request-list">{roomRequests.map(item=><article className="room-request-row" key={item._id}><div className="room-request-main"><b>{item.roomCode} · {item.roomName}</b><span>{item.date} · {item.startTime}–{item.endTime}</span><span>{item.facultyName}{item.facultyCode ? ` · ${item.facultyCode}` : ''} · {item.purpose}</span>{item.decisionNote&&<small>Admin note: {item.decisionNote}</small>}</div><div className="room-request-actions"><span className={`request-status request-${item.status}`}>{item.status}</span>{item.status==='pending'&&<><button className="request-approve" onClick={()=>reviewRoomRequest(item,'approved')}>Approve</button><button className="request-reject" onClick={()=>reviewRoomRequest(item,'rejected')}>Reject</button></>}</div></article>)}</div> : <p className="empty-note">No faculty room requests yet.</p>}</section>
    <div className="admin-lists"><section className="manage-card"><div className="list-heading"><h2>Student directory</h2><span>{students.length}</span></div><p className="form-hint">Add each student’s official Google email and academic record. Google sign-in will match that email and load this profile.</p><form className="data-form student-registry-form" onSubmit={addStudent}><label>Official college email<input name="collegeEmail" type="email" placeholder="student@college.edu" required /></label><div className="form-row"><label>Student name<input name="name" placeholder="Optional; Google fills this in" /></label><label>College ID<input name="collegeId" placeholder="Optional ID" /></label></div><div className="form-row"><label>Course<input name="course" placeholder="e.g. MCA" /></label><label>Branch<input name="branch" placeholder="e.g. MCA" /></label></div><div className="form-row"><label>Section code<input name="section" placeholder="2MCA1" required /></label><label>Admission year<input name="admissionYear" type="number" min="2000" max="2100" placeholder="2025" required /></label><label>Duration (years)<input name="courseDuration" type="number" min="1" max="10" placeholder="2" required /></label></div><button className="button-primary">Add student profile<span>→</span></button></form>{students.slice(0,6).map(person=><div className="upload-row" key={person.collegeEmail}><span className="profile-avatar">{person.name?.slice(0,1) || 'S'}</span><div><b>{person.name || person.collegeEmail}</b><small>{person.collegeEmail} · {sectionAcademicLabel(person)} · {person.linkedToGoogle ? 'Google linked' : 'Not linked yet'}</small></div></div>)}</section><section className="manage-card"><div className="list-heading"><h2>Uploaded files</h2><span>{uploads.length}</span></div>{uploads.length ? uploads.slice(0,5).map(file=><div className="upload-row" key={file.id}><span className="file-icon">{file.filename.toLowerCase().endsWith('.pdf')?'PDF':'XLS'}</span><div><b>{file.filename}</b><small>{file.kind} · {file.importedRows ? `${file.importedRows} class entries · ${file.sections.length} groups` : 'Reference file'}</small></div></div>) : <p className="empty-note">No files uploaded yet.</p>}</section><section className="manage-card"><div className="list-heading"><h2>Recent calendar events</h2><span>{events.length}</span></div>{events.slice(-5).reverse().map(item=><div className="event-row" key={item.id}><span className={`event-type event-${String(item.type).toLowerCase().replace(/\s/g,'-')}`}>{item.type}</span><div><b>{item.title}</b><small>{item.date || `${item.startDate} to ${item.endDate}`}{item.section ? ` · ${item.section}` : ''}</small></div></div>)}</section><section className="manage-card"><div className="manage-card-title"><span className="manage-icon">＋</span><div><h2>Create faculty login</h2><p>Use the instructor code that appears beside a teacher’s class in the Excel timetable.</p></div></div><form className="data-form" onSubmit={addFaculty}><label>Faculty ID<input name="collegeId" placeholder="e.g. fac102" required /></label><label>Teacher name<input name="name" placeholder="Full name" required /></label><label>Instructor code<input name="facultyCode" placeholder="e.g. KUC" required /></label><label>Password<input name="password" type="password" minLength="6" required /></label><button className="button-primary">Create faculty login<span>→</span></button></form>{faculty.length>0&&<div className="faculty-account-list">{faculty.map(person=><div className="upload-row" key={person.collegeId}><span className="profile-avatar">{person.name.slice(0,1)}</span><div><b>{person.name}</b><small>{person.collegeId} · Code {person.facultyCode}</small></div></div>)}</div>}</section></div>
  </>;
}

function FacultyPanel({ student }) {
  const [classes, setClasses] = useState([]); const [message, setMessage] = useState(''); const [error, setError] = useState('');
  useEffect(() => { request('/faculty/classes').then(data => setClasses(data.classes || [])).catch(e => setError(e.message)); }, []);
  const [selectedKey, setSelectedKey] = useState('');
  const classOptions = [...new Map(classes.map(item => [`${item.courseCode}|${item.section}|${item.branch}`, item])).values()];
  const selectedClass = classOptions.find(item => `${item.courseCode}|${item.section}|${item.branch}` === selectedKey) || classOptions[0];
  async function addEvent(event) { event.preventDefault(); const formElement = event.currentTarget; setMessage(''); setError(''); const form = new FormData(formElement); const payload = Object.fromEntries(form.entries()); if (selectedClass) Object.assign(payload, { courseCode: selectedClass.courseCode, section: selectedClass.section, branch: selectedClass.branch }); try { await request('/faculty/events', { method: 'POST', body: JSON.stringify(payload) }); setMessage('Event published to the selected class calendar.'); formElement.reset(); } catch (e) { setError(e.message); } }
  return <>
    <div className="manage-heading"><div><div className="overline">FACULTY WORKSPACE · {student.facultyCode || 'FACULTY'}</div><h1>My teaching timetable</h1><p>Your classes are matched to the instructor code in the uploaded Excel timetable.</p></div><span className="role-badge faculty-badge">FACULTY</span></div>
    <div className="faculty-grid"><section className="manage-card"><div className="list-heading"><h2>My assigned classes</h2><span>{classes.length}</span></div>{classes.length ? classes.map((item,index)=><div className="class-item" key={`${item.day}-${item.startTime}-${item.section}-${index}`}><div className="class-time">{item.day}<span>{item.startTime}–{item.endTime}</span></div><div className="class-detail"><b>{item.courseCode}</b><span>{item.section} · {item.branch} · {item.room}</span></div></div>) : <p className="empty-note">No classes found for instructor code {student.facultyCode || '—'}. Ask an admin to upload the weekly workbook and confirm your instructor code.</p>}</section>
      <section className="manage-card"><div className="manage-card-title"><span className="manage-icon">＋</span><div><h2>Publish a course event</h2><p>Choose one of your assigned classes. Students in that section will see the event.</p></div></div><form className="data-form" onSubmit={addEvent}><label>Assigned course / section<select name="assignment" value={selectedKey || (selectedClass ? `${selectedClass.courseCode}|${selectedClass.section}|${selectedClass.branch}` : '')} onChange={event => setSelectedKey(event.target.value)}>{classOptions.length ? classOptions.map(item=>{const key=`${item.courseCode}|${item.section}|${item.branch}`;return <option key={key} value={key}>{item.courseCode} · {item.section} · {item.branch}</option>}) : <option value="">{student.courseCode || 'MCA214'} · {student.section || '2MCA1'} · {student.branch || 'MCA'}</option>}</select></label><label>Event title<input name="title" placeholder="e.g. Quiz 2 or Lab Evaluation" required /></label><div className="form-row"><label>Event type<select name="type"><option>Quiz</option><option>Lab Evaluation</option></select></label><label>Date<input name="date" type="date" required /></label></div><div className="form-row"><label>Start time<input name="startTime" type="time" /></label><label>End time<input name="endTime" type="time" /></label></div><label>Room<input name="room" placeholder="Optional room" /></label><button className="button-primary">Publish event<span>→</span></button></form>{(message||error)&&<div className={`notice ${error?'notice-error':''}`}>{error||message}</div>}</section></div>
  </>;
}

function RoomsAvailability({ canRequest = false }) {
  const localToday = new Date();
  const [date, setDate] = useState(`${localToday.getFullYear()}-${String(localToday.getMonth()+1).padStart(2,'0')}-${String(localToday.getDate()).padStart(2,'0')}`);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('10:00');
  const [roomSearch, setRoomSearch] = useState('');
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [myRequests, setMyRequests] = useState([]);
  const [requestRoom, setRequestRoom] = useState(null);
  const [purpose, setPurpose] = useState('');
  const [requestMessage, setRequestMessage] = useState('');
  const [requestError, setRequestError] = useState('');
  const [requestBusy, setRequestBusy] = useState(false);
  const clockHint = time => {
    if (!time) return '';
    const [hour, minute] = time.split(':').map(Number);
    return `${hour % 12 || 12}:${String(minute).padStart(2,'0')} ${hour >= 12 ? 'PM' : 'AM'}`;
  };
  useEffect(() => { if (!canRequest) return; let active = true; request('/faculty/room-requests').then(data => { if (active) setMyRequests(data.requests || []); }).catch(() => {}); return () => { active = false; }; }, [canRequest]);
  useEffect(() => {
    let active = true;
    if (!startTime || !endTime || endTime <= startTime) { setResult(null); setError('Enter an end time later than the start time.'); setLoading(false); return () => { active = false; }; }
    setLoading(true); setError('');
    const query = new URLSearchParams({ date, startTime, endTime });
    request(`/rooms/availability?${query}`).then(data => { if (active) setResult(data); }).catch(e => { if (active) { setResult(null); setError(e.message); } }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [date, startTime, endTime]);
  const searchText = roomSearch.trim().toLowerCase();
  const matchesSearch = room => !searchText || [room.code, room.name, room.building, ...(room.aliases || [])].some(value => String(value || '').toLowerCase().includes(searchText));
  const availableRooms = useMemo(() => (result?.available || []).filter(matchesSearch), [result, searchText]);
  const busyRooms = useMemo(() => (result?.busy || []).filter(matchesSearch), [result, searchText]);
  async function submitRoomRequest(event) {
    event.preventDefault(); setRequestError(''); setRequestMessage(''); setRequestBusy(true);
    try {
      const data = await request('/faculty/room-requests', { method: 'POST', body: JSON.stringify({ roomCode: requestRoom.code, date, startTime, endTime, purpose }) });
      setRequestMessage(data.message || 'Room request sent to the administrator.'); setRequestRoom(null); setPurpose('');
      const updated = await request('/faculty/room-requests'); setMyRequests(updated.requests || []);
    } catch (e) { setRequestError(e.message); }
    finally { setRequestBusy(false); }
  }
  return <>
    <div className="manage-heading"><div><div className="overline">ROOM FINDER</div><h1>Free classrooms</h1><p>Check which rooms are not assigned to a class during your selected time.</p></div><span className="role-badge faculty-badge">{result ? `${result.total} ROOMS` : 'ROOMS'}</span></div>
    <section className="manage-card room-search-card"><div className="manage-card-title"><span className="manage-icon">⌂</span><div><h2>Find a room</h2><p>Search by room code, name, or building, then enter the time interval to check availability. Times use a 24-hour clock.</p></div></div><div className="room-search-fields"><label>Search rooms<input type="search" value={roomSearch} onChange={e=>setRoomSearch(e.target.value)} placeholder="e.g. L302 or Data Science" /></label><label>Date<input type="date" value={date} onChange={e=>setDate(e.target.value)} /></label><label>From<input type="time" value={startTime} onChange={e=>setStartTime(e.target.value)} /><small className="room-time-hint">{clockHint(startTime)}</small></label><label>Until<input type="time" value={endTime} onChange={e=>setEndTime(e.target.value)} /><small className="room-time-hint">{clockHint(endTime)}</small></label></div></section>
    {canRequest && requestRoom && <section className="manage-card room-request-composer"><div className="manage-card-title"><span className="manage-icon">＋</span><div><h2>Request {requestRoom.code}</h2><p>{requestRoom.name} · {date} · {startTime}–{endTime}</p></div></div><form className="data-form" onSubmit={submitRoomRequest}><label>Purpose for the room<input value={purpose} onChange={e=>setPurpose(e.target.value)} maxLength={500} placeholder="e.g. project meeting or extra class" required /></label><div className="room-request-form-actions"><button type="button" className="room-request-cancel" onClick={()=>setRequestRoom(null)}>Cancel</button><button className="button-primary" disabled={requestBusy}>{requestBusy?'Sending request…':'Send to admin'}<span>→</span></button></div></form>{requestError&&<div className="notice notice-error">{requestError}</div>}</section>}
    {requestMessage&&<div className="notice">{requestMessage}</div>}
    {error && <div className="notice notice-error">{error}</div>}
    {result && <><div className="room-availability-summary"><div><b>{availableRooms.length}</b><span>available{searchText ? ' matches' : ''}</span></div><div><b>{busyRooms.length}</b><span>occupied{searchText ? ' matches' : ''}</span></div><div><b>{result.day}</b><span>{result.date} · {result.startTime}–{result.endTime}</span></div></div>
      {!result.scheduleApplies && <div className="info-strip room-calendar-note"><span className="info-icon">i</span><span>No teaching schedule applies on this date according to the academic calendar, so all rooms are shown as free.</span></div>}
      <section className="manage-card room-availability-card"><div className="list-heading"><div><h2>Available rooms</h2><p className="form-hint">These rooms have no overlapping class in the timetable.</p></div><span>{availableRooms.length}</span></div>{loading ? <p className="empty-note">Updating availability…</p> : availableRooms.length ? <div className="available-room-grid">{availableRooms.map(room=><article className="available-room" key={room._id}><span className="available-room-code">{room.code}</span><div><b>{room.name}</b><small>{room.level == null ? room.building || 'Room' : `Level ${room.level}`}{room.building ? ` · ${room.building}` : ''}</small></div><i>Free</i>{canRequest&&<button className="room-request-btn" onClick={()=>{setRequestRoom(room);setRequestError('');setRequestMessage('');}}>Request</button>}</article>)}</div> : <p className="empty-note">{searchText ? 'No available rooms match your search.' : 'No free rooms for this time range.'}</p>}</section>
      <details className="manage-card busy-room-details" open><summary>Rooms allocated to classes <span>{busyRooms.length}</span></summary>{busyRooms.length ? <div className="available-room-grid">{busyRooms.map(room=><article className="available-room busy-room" key={room._id}><span className="available-room-code">{room.code}</span><div><b>{room.name}</b><small className="room-location">Location: {room.code}{room.level == null ? '' : ` · Level ${room.level}`}{room.building ? ` · ${room.building}` : ''}</small><small>{room.bookings.map(item=>`${item.startTime}–${item.endTime} · ${item.subject || item.courseCode || 'Class'}${item.subject && item.courseCode && item.subject !== item.courseCode ? ` (${item.courseCode})` : ''}${item.section ? ` · ${item.section}` : ''}${item.faculty ? ` · Faculty ${item.faculty}` : ''}`).join(' | ')}</small></div><i>Allocated</i></article>)}</div> : <p className="empty-note">{searchText ? 'No allocated rooms match your search.' : 'No rooms are allocated during this time range.'}</p>}</details>
      {canRequest&&<section className="manage-card faculty-room-requests"><div className="list-heading"><h2>My room requests</h2><span>{myRequests.length}</span></div>{myRequests.length?myRequests.map(item=><article className="faculty-request-row" key={item._id}><div><b>{item.roomCode} · {item.purpose}</b><small>{item.date} · {item.startTime}–{item.endTime}</small></div><span className={`request-status request-${item.status}`}>{item.status}</span></article>):<p className="empty-note">You have not requested a room yet.</p>}</section>}
      <p className="form-hint room-availability-footnote">Room availability reflects the uploaded recurring timetable and calendar closures. Bookings maintained outside this portal may not appear here.</p>
    </>}
  </>;
}

function eventTone(type = '') { return `event-tone-${String(type).toLowerCase().replace(/[^a-z0-9]+/g, '-')}`; }

function YearsView({ student, years, onChoose }) {
  const shownYears = years.length ? years : [2025, 2026, 2027];
  return <>
    <section className="welcome-banner"><div className="banner-shade" /><div className="welcome-text"><div className="overline light">ACADEMIC OVERVIEW</div><h1>Good to see you, {student.name.split(' ')[0]}.</h1><p>Choose an academic session to view your timetable.</p></div><div className="banner-mark">TIET <span>· PATIALA</span></div></section>
    <div className="section-head"><div><h2>Academic sessions</h2><p>{sectionAcademicLabel(student) ? `Your group: ${sectionAcademicLabel(student)}. Choose a session to view your timetable.` : 'Your timetable is organized by academic session.'}</p></div><span className="count-pill">{shownYears.length} sessions</span></div>
    <div className="year-grid">{shownYears.map((value,index)=><button className={`year-tile year-tile-${index % 3}`} key={value} onClick={() => onChoose(value)}><span className="tile-top">{value === new Date().getFullYear() ? 'CURRENT SESSION' : 'ACADEMIC SESSION'}</span><strong>{value}<i>–</i>{value + 1}</strong><span className="tile-bottom">View timetable <b>↗</b></span></button>)}</div>
    <div className="info-strip"><span className="info-icon">i</span><span>Sessions are shown according to your admission year and course duration.</span></div>
  </>;
}

function MonthsView({ year, availability, onBack, onChoose }) {
  const monthStatus = useMemo(() => new Map((availability || []).map(item => [Number(item.month) - 1, item.available])), [availability]);
  return <>
    <button className="back-link" onClick={onBack}>← <span>All academic sessions</span></button>
    <div className="section-head month-page-head"><div><div className="overline">ACADEMIC SESSION</div><h1>{year}<span>–</span>{year + 1}</h1><p>Select a month to browse the class calendar.</p></div><div className="session-badge"><span className="badge-dot" />Session timetable</div></div>
    <div className="month-grid">{MONTHS.map((name,index)=><button key={name} onClick={() => onChoose(index)} className="month-tile"><span className="month-index">{String(index + 1).padStart(2,'0')}</span><span className="month-name">{name}</span><span className={`month-status ${monthStatus.get(index) === false ? 'muted' : ''}`}><i />{monthStatus.get(index) === false ? 'No timetable published' : 'View calendar'}<b>↗</b></span></button>)}</div>
  </>;
}

function CalendarView({ year, month, selectedDate, classes, events, markers, showBack = true, backLabel = 'Back to months', onBack, onSelect, onChangeMonth }) {
  const first = new Date(year, month, 1);
  const numberOfDays = new Date(year, month + 1, 0).getDate();
  const blanks = (first.getDay() + 6) % 7;
  const previousMonthDays = new Date(year, month, 0).getDate();
  const dayCells = [...Array(blanks)].map((_, i) => ({ day: previousMonthDays - blanks + i + 1, outside: true })).concat([...Array(numberOfDays)].map((_, i) => ({ day: i + 1 })));
  const calendarCells = dayCells.map((cell, index) => {
    if (cell.outside) return <button key={index} disabled className="date-cell outside">{cell.day}</button>;
    const active = selectedDate.getDate() === cell.day && selectedDate.getMonth() === month;
    const today = cell.day === new Date().getDate() && month === new Date().getMonth() && year === new Date().getFullYear();
    const types = markers?.[cell.day] || [];
    const label = `${MONTHS[month]} ${cell.day}${types.length ? ` · ${types.join(', ')}` : ''}`;
    return <button key={index} title={label} aria-label={label} className={`date-cell ${active ? 'selected' : ''} ${today ? 'today' : ''}`} onClick={() => onSelect(new Date(year, month, cell.day))}><span>{cell.day}</span>{types.length > 0 && <span className="date-dots">{types.slice(0, 3).map(type => <i className={eventTone(type)} key={type} />)}</span>}</button>;
  });
  return <>
    {showBack && <button className="back-link" onClick={onBack}>← <span>{backLabel}</span></button>}
    <div className="calendar-page-heading"><div><div className="overline">TIMETABLE CALENDAR</div><h1>{MONTHS[month]} <span>{year}</span></h1><p>Choose a date to view its classes and events.</p></div><div className="calendar-controls"><button onClick={() => onChangeMonth(-1)} aria-label="Previous month">←</button><button onClick={() => onChangeMonth(1)} aria-label="Next month">→</button><button className="today-button" onClick={() => onSelect(new Date(year, month, new Date().getDate()))}>Today</button></div></div>
    <div className="calendar-layout"><section className="calendar-card"><div className="calendar-month-label">{MONTHS[month]} {year}</div><div className="calendar-grid">{weekDays.map(day => <div className="weekday" key={day}>{day}</div>)}{calendarCells}</div><div className="calendar-legend"><span><i className="legend-dot legend-class" />Classes</span><span><i className="legend-dot legend-mst" />MST</span><span><i className="legend-dot legend-est" />EST</span><span><i className="legend-dot legend-academic" />Academic dates</span><span><i className="legend-dot legend-holiday" />Holidays</span><span><i className="legend-ring" />Today</span></div></section>
      <section className="day-card"><div className="day-card-head"><div><div className="overline">DAILY SCHEDULE</div><h2>{selectedDate.toLocaleDateString('en-IN', { weekday: 'long', day: 'numeric', month: 'long' })}</h2></div><span className="day-number">{String(selectedDate.getDate()).padStart(2, '0')}</span></div>{events?.length > 0 && <div className="calendar-event-list">{events.map(event => <article className={`calendar-event ${eventTone(event.type)}`} key={event.id}><span className="event-type">{event.type}</span><div><b>{event.title}</b><small>{event.startTime ? `${event.startTime}${event.endTime ? `–${event.endTime}` : ''} · ` : ''}{event.courseCode ? `${event.courseCode} · ` : ''}{event.room || event.source || ''}</small></div></article>)}</div>}{classes.length ? <div className="class-list">{classes.map((item, index) => <article className="class-item" key={`${item.startTime}-${index}`}><div className="class-time">{item.startTime}<span>{item.endTime}</span></div><div className="class-detail"><b>{item.subject || item.courseCode}</b><span>{item.faculty ? `${item.faculty} · ` : ''}{item.room}</span></div><span className="class-color" /></article>)}</div> : <div className="no-classes"><span>▦</span><b>No classes scheduled</b><p>The academic calendar has no teaching schedule for this date.</p></div>}</section></div>
  </>;
}
