const formId = '7XdOQ9';
const fields = {
  name: ['cfc01aef-8d86-45f6-8ba0-2a2d16510a5a', '2d331ba7-b8a1-4f3b-8fe3-e355435ddaf8'],
  email: ['74ba2efa-6ee3-47a2-858d-cbf4965a8ad4', 'e8fefa90-1b3b-473a-9511-8200de232fd8'],
  deliveryConsent: ['c44e8ad3-b449-4494-a49f-e4cfaff05953', 'f8c0c7fb-4076-442c-bb7a-76367bbdf763'],
  publicConsent: ['e56443bc-9f1a-4c1c-99ca-690fb2754c5e', '18a0cac5-4eea-4497-9f74-1e20a340f855'],
};

class SignatureSourceError extends Error {}

function getQuestion(questions, fieldIds, title) {
  const question = questions.find(({ id, fields, isDeleted }) => !isDeleted && (
    fieldIds.includes(id) || fields?.some(({ uuid, blockGroupUuid }) => (
      fieldIds.includes(uuid) || fieldIds.includes(blockGroupUuid)
    ))
  ));
  if (!question || (title && !question.fields?.some(({ uuid, title: fieldTitle }) => (
    uuid === fieldIds[1] && fieldTitle === title
  )))) {
    throw new SignatureSourceError('The form signature fields no longer match');
  }
  return question.id;
}

function checked(response, optionId, label) {
  if (!response) return false;
  return [label, optionId, 'true', true].includes(response.answer)
    || response.formattedAnswer === label
    || (Array.isArray(response.answer) && response.answer.includes(optionId));
}

function publicDisplayName(value) {
  if (typeof value !== 'string') return '';
  const name = value.trim().replace(/\s+/gu, ' ');
  return name.length <= 120 && /\p{L}/u.test(name) && !/@|www\.|https?:|\d{5}/iu.test(name)
    ? name : '';
}

async function readSignatures(token) {
  const endDate = new Date().toISOString();
  const signal = AbortSignal.timeout(10000);
  const signatures = new Map();
  let page = 1;
  let hasMore;
  let questionIds;
  let completed = 0;

  do {
    const url = new URL(`https://api.tally.so/forms/${formId}/submissions`);
    url.search = new URLSearchParams({ filter: 'completed', page, limit: 500, endDate });
    const response = await fetch(url, {
      headers: { Authorization: `Bearer ${token}`, 'Tally-Version': '2025-02-01' },
      redirect: 'error',
      signal,
    });
    if (!response.ok) throw new SignatureSourceError(`Tally responded with status ${response.status}`);

    const data = await response.json();
    if (data.page !== page || !Array.isArray(data.submissions) || typeof data.hasMore !== 'boolean') {
      throw new SignatureSourceError('Tally returned an invalid submission page');
    }
    questionIds ??= {
      name: getQuestion(data.questions, fields.name),
      email: getQuestion(data.questions, fields.email),
      deliveryConsent: getQuestion(data.questions, fields.deliveryConsent, 'I agree'),
      publicConsent: getQuestion(data.questions, fields.publicConsent, 'Yes, list me publicly'),
    };

    for (const submission of data.submissions) {
      if (submission.isCompleted !== true) continue;
      completed += 1;
      const responses = new Map(submission.responses.map(response => [response.questionId, response]));
      const value = key => responses.get(questionIds[key]);
      if (!checked(value('deliveryConsent'), fields.deliveryConsent[1], 'I agree')) continue;

      const email = value('email')?.answer?.trim().toLowerCase();
      const submittedAt = Date.parse(submission.submittedAt);
      if (!email || !Number.isFinite(submittedAt)) continue;

      const previous = signatures.get(email);
      const name = checked(value('publicConsent'), fields.publicConsent[1], 'Yes, list me publicly')
        ? publicDisplayName(value('name')?.answer) : '';
      if (!previous || submittedAt > previous.submittedAt || (submittedAt === previous.submittedAt && !name)) {
        signatures.set(email, { name, submittedAt });
      }
    }

    hasMore = data.hasMore;
    page += 1;
  } while (hasMore);

  if (completed > 0 && signatures.size === 0) {
    throw new SignatureSourceError('Required signature answers could not be read');
  }
  const names = [...signatures.values()].map(({ name }) => name).filter(Boolean);
  names.sort((a, b) => a.localeCompare(b));
  return { count: signatures.size, names };
}

function unavailable() {
  return Response.json({ error: 'Signature totals are temporarily unavailable' }, {
    status: 503,
    headers: { 'Cache-Control': 'no-store' },
  });
}

export default {
  async fetch(request) {
    if (request.method !== 'GET') {
      return new Response(null, { status: 405, headers: { Allow: 'GET' } });
    }

    const token = process.env.STANFORD_LETTER_TALLY_TOKEN;
    if (!token) return unavailable();

    try {
      return Response.json(await readSignatures(token), {
        headers: {
          'Cache-Control': 'no-store',
          'Vercel-CDN-Cache-Control': 'public, s-maxage=25',
        },
      });
    } catch (error) {
      console.warn(error instanceof SignatureSourceError ? error.message : 'The Tally submission request failed');
      return unavailable();
    }
  },
};
