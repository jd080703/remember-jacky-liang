const emailDraftTotal = document.getElementById('email-draft-total');
const initialEmailDraftCount = Number(emailDraftTotal.textContent);
const formatEmailDraftCount = new Intl.NumberFormat('en-US');
const emailDraftStorageKey = 'remember-jacky-email-draft-recorded';
let recordedEmailDraft = false;

function recordEmailDraft() {
  if (recordedEmailDraft || typeof window.va !== 'function') return;
  recordedEmailDraft = true;

  try {
    if (localStorage.getItem(emailDraftStorageKey)) return;
  } catch {
    // The in-memory flag still prevents duplicate events on this page.
  }

  // Report the virtual draft view without including mailto or draft contents.
  window.va('pageview', { path: '/email-draft', route: '/email-draft' });
  try {
    localStorage.setItem(emailDraftStorageKey, '1');
  } catch {
    // This browser may disable persistent storage.
  }
}

async function refreshEmailDraftCount() {
  try {
    const response = await fetch('/api/email-draft-count');
    if (!response.ok) return;

    const { draftVisitors } = await response.json();
    if (!Number.isSafeInteger(draftVisitors) || draftVisitors < 0) return;

    emailDraftTotal.textContent = formatEmailDraftCount.format(initialEmailDraftCount + draftVisitors);
  } catch {
    // Keep the last successfully loaded count when a refresh fails.
  }
}

document.addEventListener('email-draft-prepared', recordEmailDraft);
document.getElementById('school-compose').addEventListener('click', ({ currentTarget }) => {
  if (currentTarget.protocol === 'mailto:') recordEmailDraft();
});

refreshEmailDraftCount();
window.setInterval(refreshEmailDraftCount, 5 * 60 * 1000);
