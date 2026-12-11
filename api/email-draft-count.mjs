import campusDirectory from '../campus-directory.json' with { type: 'json' };

const campusPathPrefix = '/email-draft/school/';
const campusNames = new Map(campusDirectory.schools.map(({ id, name }) => [String(id), name]));
const campusActivityWindow = 30 * 24 * 60 * 60 * 1000;

function unavailable() {
  return Response.json({ error: 'Email draft count unavailable' }, {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}

async function queryVisits(endpoint, params, token) {
  const url = new URL(`https://api.vercel.com/v1/query/web-analytics/visits/${endpoint}`);
  url.searchParams.set('projectId', process.env.VERCEL_PROJECT_ID || 'remember-jacky-liang');
  url.searchParams.set('slug', 'jessica-92bc');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok) throw new Error(`Vercel ${endpoint} returned status ${response.status}`);

  const payload = await response.json();
  return payload.data;
}

async function getCampusActivity(token) {
  const now = Date.now();
  const rows = await queryVisits('aggregate', {
    by: 'requestPath',
    filter: `startswith(requestPath, '${campusPathPrefix}')`,
    limit: '250',
    since: new Date(now - campusActivityWindow).toISOString(),
    until: new Date(now).toISOString(),
  }, token);
  if (!Array.isArray(rows)) throw new Error('Vercel returned an invalid draft activity breakdown');

  const campuses = [];
  for (const { requestPath, visitors } of rows) {
    if (!requestPath?.startsWith(campusPathPrefix) || !Number.isSafeInteger(visitors) || visitors < 1) continue;
    const name = campusNames.get(requestPath.slice(campusPathPrefix.length));
    if (name) campuses.push({ name, visitors });
  }
  return campuses;
}

export default {
  async fetch(request) {
    if (request.method !== 'GET') {
      return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    }

    const token = process.env.VERCEL_ANALYTICS_TOKEN;
    if (!token) return unavailable();

    const [total, campusActivity] = await Promise.allSettled([
      queryVisits('count', { filter: "requestPath eq '/email-draft'" }, token),
      getCampusActivity(token),
    ]);
    if (total.status === 'rejected') console.warn(total.reason);
    if (campusActivity.status === 'rejected') console.warn(campusActivity.reason);
    const draftVisitors = total.value?.visitors;
    if (!Number.isSafeInteger(draftVisitors) || draftVisitors < 0) return unavailable();

    return Response.json({ draftVisitors, campuses: campusActivity.value ?? null }, {
      headers: {
        'Cache-Control': 'public, max-age=0, must-revalidate',
        'Vercel-CDN-Cache-Control': 'max-age=300',
      },
    });
  },
};
