import campusDirectory from '../campus-directory.json' with { type: 'json' };

const campusPathPrefix = '/email-draft/school/';
const campusNames = new Map(campusDirectory.schools.map(({ id, name }) => [`${campusPathPrefix}${id}`, name]));
const campusActivityWindow = 30 * 24 * 60 * 60 * 1000;
const campusQuerySize = 50;
const campusBaselineHour = Date.parse('2026-12-11T06:00:00Z');
const trackedAtBaseline = new Map([[`${campusPathPrefix}193900`, 1]]); // NYU
const campusBaselines = new Map(Object.entries({
  243744: 3, // Stanford University
  190150: 3, // Columbia University
  198419: 1, // Duke University
  217493: 1, // Rhode Island School of Design
  145637: 1, // University of Illinois Urbana-Champaign
  193900: 2, // New York University: one reported and one already tracked
  194578: 1, // Pratt Institute
  186131: 1, // Princeton University
  166683: 2, // Massachusetts Institute of Technology
  166027: 2, // Harvard University
  130794: 2, // Yale University
  128744: 1, // University of Bridgeport
  126614: 1, // University of Colorado Boulder
}).map(([id, count]) => [`${campusPathPrefix}${id}`, count]));
const otherCampusPaths = [...campusNames.keys()].filter(path => !campusBaselines.has(path));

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
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    const reason = payload?.error?.message;
    throw new Error(`Vercel ${endpoint} returned status ${response.status}${reason ? ` (${reason.slice(0, 250)})` : ''}`);
  }

  const payload = await response.json();
  return payload.data;
}

async function queryCampusVisits(paths, since, until, token) {
  const queries = [];
  for (let index = 0; index < paths.length; index += campusQuerySize) {
    const group = paths.slice(index, index + campusQuerySize);
    queries.push(queryVisits('aggregate', {
      by: 'requestPath',
      filter: `requestPath in (${group.map(path => `'${path}'`).join(',')})`,
      limit: String(group.length),
      since: new Date(since).toISOString(),
      until: new Date(until).toISOString(),
    }, token));
  }
  const results = await Promise.all(queries);
  if (!results.every(Array.isArray)) throw new Error('Vercel returned an invalid draft activity breakdown');
  return results.flat();
}

async function getCampusActivity(token) {
  const now = Date.now();
  const windowStart = now - campusActivityWindow;
  // The analytics breakdown starts at the hour. Subtract activity already present at the snapshot.
  const [newVisits, otherVisits] = await Promise.all([
    queryCampusVisits([...campusBaselines.keys()], Math.max(windowStart, campusBaselineHour), now, token),
    queryCampusVisits(otherCampusPaths, windowStart, now, token),
  ]);

  const totals = new Map(campusBaselines);
  const includesBaselineHour = windowStart < campusBaselineHour + 60 * 60 * 1000;
  for (const { requestPath, visitors } of [...newVisits, ...otherVisits]) {
    if (campusNames.has(requestPath) && Number.isSafeInteger(visitors) && visitors > 0) {
      const alreadyCounted = includesBaselineHour ? trackedAtBaseline.get(requestPath) ?? 0 : 0;
      totals.set(requestPath, (totals.get(requestPath) ?? 0) + Math.max(0, visitors - alreadyCounted));
    }
  }
  const campuses = [...totals].map(([path, visitors]) => ({ name: campusNames.get(path), visitors }));
  return campuses.sort((a, b) => b.visitors - a.visitors || a.name.localeCompare(b.name));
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
