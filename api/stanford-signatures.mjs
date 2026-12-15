const formId = '7XdOQ9';
const fields = {
  name: {
    group: 'cfc01aef-8d86-45f6-8ba0-2a2d16510a5a',
    field: '2d331ba7-b8a1-4f3b-8fe3-e355435ddaf8',
    title: 'Full name',
  },
  email: {
    group: '74ba2efa-6ee3-47a2-858d-cbf4965a8ad4',
    field: 'e8fefa90-1b3b-473a-9511-8200de232fd8',
    title: 'Email address',
  },
  deliveryConsent: {
    group: 'c44e8ad3-b449-4494-a49f-e4cfaff05953',
    field: 'f8c0c7fb-4076-442c-bb7a-76367bbdf763',
    title: 'I have read the letter and authorize the organizers to include my name and Stanford affiliation in the copy delivered to Stanford.',
    choice: 'I agree',
  },
  publicConsent: {
    group: 'e56443bc-9f1a-4c1c-99ca-690fb2754c5e',
    field: '18a0cac5-4eea-4497-9f74-1e20a340f855',
    title: 'You may list my name and Stanford affiliation publicly with the letter.',
    choice: 'Yes, list me publicly',
  },
};

class SignatureSourceError extends Error {}

function getQuestion(questions, fieldKey) {
  const { group, field, title, choice } = fields[fieldKey];
  const active = questions.filter(({ isDeleted }) => !isDeleted);
  const match = active.find(({ id, fields }) => id === group || id === field || fields?.some(
    ({ uuid, blockGroupUuid }) => uuid === field || blockGroupUuid === group
  ));
  const byTitle = active.filter(question => [title, choice].filter(Boolean).includes(question.title?.trim()));
  const question = match ?? (byTitle.length === 1 ? byTitle[0] : null);
  if (!question) {
    throw new SignatureSourceError(`Could not match the Tally ${fieldKey} field`);
  }
  const checkboxFields = question.fields?.filter(({ type }) => type === 'CHECKBOX') ?? [];
  const singleCheckbox = (checkboxFields.length === 1 && checkboxFields[0].uuid === field)
    || (question.fields?.length === 1 && question.fields[0].uuid === field)
    || question.id === field || question.title === choice;
  return { id: question.id, singleCheckbox };
}

function checked(response, question, { field, choice }) {
  if (!response) return false;
  const { answer, formattedAnswer } = response;
  if (Array.isArray(answer)) return answer.includes(field) || answer.includes(choice);
  if (typeof answer === 'string' && answer.startsWith('[')) {
    try {
      const options = JSON.parse(answer);
      return Array.isArray(options) && (options.includes(field) || options.includes(choice));
    } catch {
      return false;
    }
  }
  return [choice, field].includes(answer)
    || formattedAnswer === choice
    || (question.singleCheckbox && [true, 'true', 1, '1'].includes(answer));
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
  let deliveryConsentAnswers = 0;
  let matchedEmailAnswers = 0;
  let matchedDeliveryAnswers = 0;
  let validSubmissionDates = 0;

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
    questionIds ??= Object.fromEntries(Object.keys(fields).map(key => [key, getQuestion(data.questions, key)]));

    for (const submission of data.submissions) {
      if (submission.isCompleted !== true) continue;
      completed += 1;
      const responses = new Map(submission.responses.map(response => [response.questionId, response]));
      const value = key => responses.get(questionIds[key].id) ?? responses.get(fields[key].field)
        ?? responses.get(fields[key].group);
      matchedEmailAnswers += Number(Boolean(value('email')));
      matchedDeliveryAnswers += Number(Boolean(value('deliveryConsent')));
      if (!checked(value('deliveryConsent'), questionIds.deliveryConsent, fields.deliveryConsent)) continue;

      deliveryConsentAnswers += 1;
      const rawEmail = value('email')?.answer;
      const email = typeof rawEmail === 'string' ? rawEmail.trim().toLowerCase() : '';
      const submittedAt = Date.parse(submission.submittedAt);
      validSubmissionDates += Number(Number.isFinite(submittedAt));
      if (!email || !Number.isFinite(submittedAt)) continue;

      const previous = signatures.get(email);
      const name = checked(value('publicConsent'), questionIds.publicConsent, fields.publicConsent)
        ? publicDisplayName(value('name')?.answer) : '';
      if (!previous || submittedAt > previous.submittedAt || (submittedAt === previous.submittedAt && !name)) {
        signatures.set(email, { name, submittedAt });
      }
    }

    hasMore = data.hasMore;
    page += 1;
  } while (hasMore);

  if (completed > 0 && signatures.size === 0) {
    throw new SignatureSourceError(`Required signature answers could not be read (${matchedEmailAnswers} email fields, ${matchedDeliveryAnswers} delivery fields, ${deliveryConsentAnswers} affirmations, ${validSubmissionDates} valid dates)`);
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
