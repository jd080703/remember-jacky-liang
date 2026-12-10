function unavailable() {
  return Response.json({ error: 'Email draft count unavailable' }, {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request) {
    if (request.method !== 'GET') {
      return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    }

    const token = process.env.VERCEL_ANALYTICS_TOKEN;
    if (!token) return unavailable();

    const url = new URL('https://api.vercel.com/v1/query/web-analytics/visits/count');
    url.searchParams.set('projectId', process.env.VERCEL_PROJECT_ID || 'remember-jacky-liang');
    url.searchParams.set('slug', 'jessica-92bc');
    url.searchParams.set('filter', "requestPath eq '/email-draft'");

    try {
      const response = await fetch(url, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(5000),
      });
      if (!response.ok) {
        console.warn('Vercel Web Analytics returned status', response.status);
        return unavailable();
      }

      const payload = await response.json();
      const draftVisitors = payload.data?.visitors;
      if (!Number.isSafeInteger(draftVisitors) || draftVisitors < 0) return unavailable();

      return Response.json({ draftVisitors }, {
        headers: {
          'Cache-Control': 'public, max-age=0, must-revalidate',
          'Vercel-CDN-Cache-Control': 'max-age=300',
        },
      });
    } catch {
      return unavailable();
    }
  },
};
