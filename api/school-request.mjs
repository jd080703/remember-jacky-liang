import { createHash } from 'node:crypto';
import { head, put } from '@vercel/blob';

const headers = { 'Cache-Control': 'no-store' };

export default {
  async fetch(request) {
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } });
    }

    const origin = request.headers.get('origin');
    if (origin && origin !== new URL(request.url).origin) {
      return new Response(null, { status: 403, headers });
    }
    if (request.headers.get('content-type')?.split(';')[0] !== 'application/json') {
      return new Response(null, { status: 415, headers });
    }
    if (Number(request.headers.get('content-length')) > 1024) {
      return new Response(null, { status: 413, headers });
    }

    let schoolName;
    try {
      const body = await request.text();
      if (Buffer.byteLength(body) > 1024) return new Response(null, { status: 413, headers });
      const payload = JSON.parse(body);
      schoolName = payload?.schoolName?.normalize('NFKC').trim().replace(/ +/g, ' ');
    } catch {
      return new Response(null, { status: 400, headers });
    }
    if (!schoolName || schoolName.length > 120 || !/^[\p{L}\p{M}\p{N} .,'’ʻ&()\-–]+$/u.test(schoolName) ||
        (schoolName.match(/\p{L}/gu)?.length ?? 0) < 2) {
      return new Response(null, { status: 400, headers });
    }

    const normalized = schoolName.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
    const digest = createHash('sha256').update(normalized).digest('hex').slice(0, 20);
    const slug = normalized.replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 55);
    const pathname = `school-requests/${slug || 'school'}-${digest}.json`;

    try {
      await put(pathname, JSON.stringify({ schoolName, requestedAt: new Date().toISOString() }), {
        access: 'private',
        contentType: 'application/json',
        abortSignal: AbortSignal.timeout(6000),
      });
    } catch {
      // A duplicate submission can use the request already in the inbox.
      try {
        await head(pathname, { abortSignal: AbortSignal.timeout(4000) });
      } catch {
        console.warn('Unable to save a school request');
        return new Response(null, { status: 503, headers });
      }
    }
    return new Response(null, { status: 202, headers });
  },
};
