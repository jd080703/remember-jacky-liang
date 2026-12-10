const visitorCount = document.getElementById('visitor-count');
const formatVisitorCount = new Intl.NumberFormat('en-US');

async function refreshVisitorCount() {
  try {
    const response = await fetch('/api/visitor-count');
    if (!response.ok) return;

    const { visitors } = await response.json();
    if (!Number.isSafeInteger(visitors) || visitors < 0) return;

    const label = visitors === 1 ? 'person has' : 'people have';
    visitorCount.textContent = `${formatVisitorCount.format(visitors)} ${label} visited this site`;
    visitorCount.hidden = false;
  } catch {
    // Keep the last successfully loaded count when a refresh fails.
  }
}

refreshVisitorCount();
window.setInterval(refreshVisitorCount, 5 * 60 * 1000);
