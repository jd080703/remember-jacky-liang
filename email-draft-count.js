const emailDraftTotal = document.getElementById('email-draft-total');
const initialEmailDraftCount = Number(emailDraftTotal.textContent);
const formatEmailDraftCount = new Intl.NumberFormat('en-US');
const emailDraftStorageKey = 'remember-jacky-email-draft-recorded';
const campusActivityStorageKey = 'remember-jacky-campus-activity-position';
const recordedDraftPaths = new Set();
const campusActivity = document.getElementById('campus-draft-activity');
const campusActivityList = document.getElementById('campus-draft-activity-list');
const campusActivityCurrent = document.getElementById('campus-draft-activity-current');
const campusActivityToggle = document.getElementById('campus-draft-activity-toggle');
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
let campusMessages = [];
let currentCampus = 0;
let activityPaused = false;
let lastCampusName;

try {
  lastCampusName = localStorage.getItem(campusActivityStorageKey);
} catch {
  // Rotation can still keep its place while the page is open.
}

function recordDraftVisit(path, storageKey) {
  if (recordedDraftPaths.has(path) || typeof window.va !== 'function') return;
  recordedDraftPaths.add(path);

  try {
    if (localStorage.getItem(storageKey)) return;
  } catch {
    // The in-memory flag still prevents duplicate events on this page.
  }

  // A virtual draft view contains only the action and, when selected, the campus ID.
  window.va('pageview', { path, route: path });
  try {
    localStorage.setItem(storageKey, '1');
  } catch {
    // This browser may disable persistent storage.
  }
}

function recordEmailDraft(schoolId) {
  recordDraftVisit('/email-draft', emailDraftStorageKey);
  if (schoolId) {
    recordDraftVisit(`/email-draft/school/${schoolId}`, `${emailDraftStorageKey}-school-${schoolId}`);
  }
}

function updateActivityView() {
  const showList = campusMessages.length > 0 && (reducedMotion.matches || activityPaused);
  campusActivityCurrent.hidden = showList;
  campusActivityList.hidden = !showList;
  campusActivityToggle.hidden = reducedMotion.matches || campusMessages.length < 2;
  campusActivityToggle.setAttribute('aria-expanded', String(showList));
  campusActivityToggle.textContent = activityPaused ? 'Resume' : 'Pause and show all';
}

function displayCurrentCampus() {
  const campus = campusMessages[currentCampus];
  campusActivityCurrent.textContent = campus?.message || 'Campus activity will appear here as people prepare school drafts.';
  if (!campus || campus.name === lastCampusName) return;

  lastCampusName = campus.name;
  try {
    localStorage.setItem(campusActivityStorageKey, lastCampusName);
  } catch {
    // The current campus remains available in memory.
  }
}

function renderCampusActivity(campuses) {
  if (!Array.isArray(campuses)) return;

  campusMessages = campuses.map(({ name, visitors }) => ({
    name,
    message: visitors === 1
      ? `Someone from ${name} has drafted their email.`
      : `${formatEmailDraftCount.format(visitors)} people from ${name} have drafted their email.`,
  }));
  const savedPosition = campusMessages.findIndex(campus => campus.name === lastCampusName);
  currentCampus = savedPosition >= 0 ? savedPosition : Math.floor(Math.random() * campusMessages.length);
  campusActivity.hidden = false;
  displayCurrentCampus();
  campusActivityList.replaceChildren(...campusMessages.map(({ message }) => {
    const item = document.createElement('li');
    item.textContent = message;
    return item;
  }));
  updateActivityView();
}

async function refreshEmailDraftCount() {
  try {
    const response = await fetch('/api/email-draft-count');
    if (!response.ok) return;

    const { draftVisitors, campuses } = await response.json();
    if (!Number.isSafeInteger(draftVisitors) || draftVisitors < 0) return;

    emailDraftTotal.textContent = formatEmailDraftCount.format(initialEmailDraftCount + draftVisitors);
    renderCampusActivity(campuses);
  } catch {
    // Keep the last successfully loaded count when a refresh fails.
  }
}

document.addEventListener('email-draft-prepared', ({ detail }) => recordEmailDraft(detail));
document.getElementById('school-compose').addEventListener('click', ({ currentTarget }) => {
  if (currentTarget.protocol === 'mailto:') {
    recordEmailDraft(document.getElementById('school-letter').dataset.schoolId);
  }
});
campusActivityToggle.addEventListener('click', () => {
  activityPaused = !activityPaused;
  updateActivityView();
});
reducedMotion.addEventListener('change', updateActivityView);

refreshEmailDraftCount();
window.setInterval(refreshEmailDraftCount, 5 * 60 * 1000);
window.setInterval(() => {
  if (campusMessages.length < 2 || activityPaused || reducedMotion.matches || document.hidden) return;
  currentCampus = (currentCampus + 1) % campusMessages.length;
  displayCurrentCampus();
  campusActivityCurrent.animate([{ opacity: .15 }, { opacity: 1 }], { duration: 300 });
}, 6000);
