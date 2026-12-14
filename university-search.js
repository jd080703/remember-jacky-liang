const finder = document.getElementById('school-finder');
const form = document.getElementById('school-search');
const queryInput = document.getElementById('school-query');
const browse = document.getElementById('school-browse');
const resultPanel = document.getElementById('school-results');
const results = document.getElementById('school-matches');
const resultStatus = document.getElementById('school-search-status');
const draftSection = document.getElementById('school-draft');
const draftHeading = document.getElementById('school-draft-title');
const campusAddress = document.getElementById('school-campus');
const responseNotice = document.getElementById('school-response-notice');
const responseNoticeTitle = document.getElementById('school-response-notice-title');
const responseNoticeSummary = document.getElementById('school-response-summary');
const responseNoticeLink = document.getElementById('school-response-link');
const contactsList = document.getElementById('school-contacts');
const resourceList = document.getElementById('school-resources');
const eventList = document.getElementById('school-events');
const vigilDirectory = document.getElementById('school-vigil-directory');
const contactNote = document.getElementById('school-contact-note');
const draft = document.getElementById('school-letter');
const composeLink = document.getElementById('school-compose');
const draftStatus = document.getElementById('school-copy-status');
const senderName = document.getElementById('school-sender-name');
const senderAffiliation = document.getElementById('school-sender-affiliation');
const senderEmail = document.getElementById('school-sender-email');
const requestForm = document.getElementById('school-request');
const requestName = document.getElementById('school-request-name');
const requestStatus = document.getElementById('school-request-status');
const responseExcerpt = document.getElementById('outreach-response-excerpt');
const responseSchools = document.getElementById('outreach-response-schools');
document.getElementById('prompt-response-excerpt').textContent = responseExcerpt.textContent;

const organizerUrl = 'https://www.ucausa.org/national-rally';
const vigilWeekendEnd = Date.parse('2026-12-14T12:00:00Z');
const firstStudentClassYear = 2027;
const subject = 'Request for a university acknowledgment of Jacky Jie Cai Liang and support for students';
const contactRoles = ['president', 'provost', 'student'];
const englishList = new Intl.ListFormat('en', { style: 'long', type: 'conjunction' });
const nameConnectors = new Set(['of', 'the', 'at', 'and']);
const resourceRequests = {
  counseling: ['Counseling and crisis support', 'including culturally responsive counseling or support groups'],
  community: ['Asian American or AAPI student support', 'as a place for students to connect with peers and staff'],
  student: ['Dean of Students or student affairs care team', 'for check-ins, academic flexibility, and help supporting a friend'],
  international: ['International student support', 'including language-access assistance where available'],
  reporting: ['Campus harassment and discrimination reporting', 'along with Stop AAPI Hate (https://stopaapihate.org/) for off-campus incidents'],
};
const internationalResourceRequests = {
  ...resourceRequests,
  counseling: ['Counselling and crisis support', 'including culturally responsive counselling or support groups'],
  community: ['Asian student societies or peer support', 'as a place for students to connect with peers and staff'],
  student: ['Student Services or the campus wellbeing team', 'for check-ins, academic flexibility, and help supporting a friend'],
  reporting: ['Campus harassment and discrimination reporting', 'for students who experience harassment or discrimination'],
};

let directory = [];
let eventsById = {};
let selectedSchool;
let visibleEvents = [];
let showingAll = false;
let lookupUnavailable = false;

function normalizeSearch(value) {
  return value.toLowerCase().normalize('NFKD').replace(/\p{Diacritic}/gu, '')
    .replace(/['’ʻ]/g, '').replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ').trim().replace(/^the /, '')
    .replace(/\b(?:[a-z] )+[a-z]\b/g, letters => letters.replace(/ /g, ''));
}

function matchScore(school, query, words) {
  if (school.searchNames.includes(query)) return 3;
  if (school.searchNames.some(name => name.startsWith(query))) return 2;
  if (words.length && words.every(word => school.searchWords.some(candidate => candidate.startsWith(word)))) return 1;
  return 0;
}

function closeResults() {
  resultPanel.hidden = true;
  showingAll = false;
  browse.setAttribute('aria-expanded', 'false');
}

function showMatches(all = false) {
  showingAll = all;
  browse.setAttribute('aria-expanded', String(all));
  const query = normalizeSearch(queryInput.value);
  results.replaceChildren();
  if (!query && !all && !lookupUnavailable) {
    closeResults();
    return;
  }
  resultPanel.hidden = false;

  if (lookupUnavailable) {
    resultStatus.textContent = 'Campus search is unavailable. Use the general email template or agent prompt below.';
    return;
  }
  if (!directory.length) {
    resultStatus.textContent = 'Loading the campus directory…';
    return;
  }

  const words = query.split(' ').filter(word => !nameConnectors.has(word));
  const matches = all ? directory : directory.map(school => ({ school, score: matchScore(school, query, words) }))
    .filter(match => match.score > 0).sort((a, b) => b.score - a.score).map(match => match.school);
  if (!matches.length) {
    resultStatus.textContent = 'No matches. Try another name or use the agent prompt below.';
    return;
  }
  const limit = all ? matches.length : 10;
  resultStatus.textContent = matches.length > limit ? `Showing the first ${limit} of ${matches.length} matches.`
    : `${matches.length} ${matches.length === 1 ? 'campus' : 'campuses'}`;
  for (const school of matches.slice(0, limit)) {
    const item = document.createElement('li');
    const button = document.createElement('button');
    const location = document.createElement('small');
    button.type = 'button';
    button.className = 'school-result';
    button.textContent = school.name;
    location.textContent = `${school.city}, ${school.state}`;
    button.append(location);
    button.addEventListener('click', () => selectSchool(school));
    item.append(button);
    results.append(item);
  }
}

function listLink(list, label, url, extra = '') {
  const item = document.createElement('li');
  const link = document.createElement('a');
  link.textContent = label;
  link.href = url;
  item.append(link);
  if (extra) item.append(` · ${extra}`);
  list.append(item);
}

function upcomingFor(school) {
  return school.vigils.map(id => eventsById[id]).filter(event => event && Date.now() < Date.parse(event.expires));
}

function isUnitedStatesCampus(school) {
  return school.state !== 'UK' && school.country !== 'Canada';
}

function getAffiliationRole(affiliation) {
  if (/\b(?:faculty|professor|lecturer|instructor)\b/i.test(affiliation)) return 'faculty';
  if (/\b(?:staff|employee|administrator)\b/i.test(affiliation)) return 'community';
  if (/\b(?:alum|alumnus|alumna|alumni|alumnae)\b/i.test(affiliation)) return 'alumni';
  if (/\bstudent\b(?!\s+(?:affairs|services|support)\b)/i.test(affiliation)) return 'student';

  const classYear = affiliation.match(/\b(?:(?:19|20)\d{2}|\d{2})\b/g)?.at(-1);
  if (!classYear) return 'community';
  const year = Number(classYear.length === 2 ? `20${classYear}` : classYear);
  return year >= firstStudentClassYear ? 'student' : 'alumni';
}

function updateDraft() {
  if (!selectedSchool) return;
  const { id, name, offices, country } = selectedSchool;
  const isUS = isUnitedStatesCampus(selectedSchool);
  const affiliation = senderAffiliation.value.trim();
  const affiliationRole = getAffiliationRole(affiliation);
  const affiliationDescription = {
    faculty: `a faculty member at ${name}`,
    community: `a member of the university community at ${name}`,
    alumni: `an alum of ${name}`,
    student: `a student at ${name}`,
  }[affiliationRole];
  const mailingOffices = contactRoles.filter(role => offices[role]?.email);
  const to = [...new Set(mailingOffices.map(role => offices[role].email))];
  const alumniEmail = affiliationRole === 'alumni' ? offices.alumni?.email : undefined;
  const cc = [...new Set([offices.community?.email, alumniEmail].filter(Boolean).map(email => email.toLowerCase()))]
    .filter(email => !to.some(recipient => recipient.toLowerCase() === email));
  const recipientLines = [`To: ${to.length ? to.join(', ') : 'Campus leadership (see official contact links)'}`];
  if (cc.length) recipientLines.push(`Cc: ${cc.join(', ')}`);
  recipientLines.push(`Subject: ${subject}`);

  let recipientNote = 'Published office emails are included in the draft.';
  if (!to.length) {
    recipientNote = 'Add a recipient using the official office pages below, or paste the draft into a campus contact form.';
  } else if (mailingOffices.length < contactRoles.length) {
    recipientNote = 'The draft uses the available office emails. Open the campus contacts below for other recipient options.';
  }
  if (affiliationRole === 'alumni' && !alumniEmail) {
    recipientNote += offices.alumni
      ? ' See the alumni office contact page below.'
      : ' You can add your alumni office to Cc if you have its email address.';
  }
  contactNote.textContent = recipientNote;

  const namedLeaders = [...new Set(contactRoles.map(role => offices[role]?.leader?.greeting).filter(Boolean))];
  const greeting = namedLeaders.length ? englishList.format(namedLeaders) : `${name} leadership`;
  const peerSchools = Array.from(responseSchools.children)
    .filter(example => example.dataset.campusId !== String(id))
    .map(example => example.textContent);
  const peerResponses = responseExcerpt.textContent.replace(responseSchools.textContent, englishList.format(peerSchools));

  const resources = Object.entries(isUS ? resourceRequests : internationalResourceRequests).map(([role, [fallback, purpose]]) => {
    const resource = offices[role];
    const nameAndLink = resource ? `${resource.name} (${resource.url})` : fallback;
    return `• ${nameAndLink}, ${purpose}.`;
  });

  const vigils = visibleEvents.map(event => `• ${event.title}, ${event.city} · ${event.when} · ${event.address}. ${event.url}`);
  let eventRequest = 'If you hear about any upcoming local remembrance gatherings, please consider sharing those details with students.';
  if (vigils.length) {
    eventRequest = `Please also consider sharing these local gatherings in memory of Jacky Liang. The linked announcements have more details.\n\n${vigils.join('\n')}`;
  } else if (isUS && Date.now() < vigilWeekendEnd) {
    eventRequest = `Please also consider sharing any local National Jacky Liang Day vigils or remembrance gatherings listed by United Chinese Americans (${organizerUrl}).`;
  }

  let studentCommunities = 'students of Asian heritage';
  if (isUS) studentCommunities = 'Asian and Asian American students';
  if (country === 'Canada') studentCommunities = 'Asian and Asian Canadian students';
  const body = `Dear ${greeting},

I’m ${affiliationDescription}, and I’m writing to ask the university to acknowledge the death of Jacky Jie Cai Liang and share resources for students who are grieving. Mr. Liang was a 42-year-old chef and father. He died on December 4, 2026, nine days after he was attacked on his subway commute home from work in Brooklyn.

This news has been painful for many students, including ${studentCommunities}, international students, and those who work late or rely on public transit. It can also bring up fear for anyone who has faced harassment or violence. A campus message would help students feel seen and make it easier to reach someone if they need support. As of December 9, no hate-crime charge had been reported, and the investigation was ongoing. My request is for the university to acknowledge the loss and support students while investigators do their work.

${peerResponses}

Could the university send students a brief acknowledgment and point them to the following resources?

${resources.join('\n')}

I would also appreciate an informal, facilitated space for students who would like to talk, listen, or spend time together.

${eventRequest}

Everyone in our community deserves to feel safe on their way home, at work, and on campus. Thank you for considering how ${name} can support students through this loss.

Sincerely,
${senderName.value.trim() || '[Your name]'}
${affiliation || '[Your affiliation]'}
${senderEmail.value.trim() || '[Your email address]'}`;

  draft.textContent = `${recipientLines.join('\n')}\n\n${body}`;

  const recipients = to.map(email => encodeURIComponent(email).replace('%40', '@')).join(',');
  const headers = new URLSearchParams({ subject, body: body.replace(/\n/g, '\r\n') });
  if (cc.length) headers.set('cc', cc.join(','));
  composeLink.href = `mailto:${recipients}?${headers.toString().replace(/\+/g, '%20')}`;
}

function selectSchool(school) {
  selectedSchool = school;
  visibleEvents = upcomingFor(school);
  const isUS = isUnitedStatesCampus(school);
  queryInput.value = school.name;
  closeResults();
  draft.dataset.schoolId = String(school.id);
  draftHeading.textContent = school.name;
  campusAddress.textContent = school.address;
  const response = document.querySelector(`#university-responses article[id][data-campus-id="${school.id}"]`);
  responseNotice.hidden = !response;
  if (response) {
    responseNoticeTitle.textContent = `${response.dataset.responseName || school.name} has responded`;
    responseNoticeSummary.textContent = response.dataset.draftSummary || '';
    responseNoticeLink.href = `#${response.id}`;
  }
  draftStatus.textContent = '';
  contactsList.replaceChildren();
  resourceList.replaceChildren();
  eventList.replaceChildren();
  vigilDirectory.hidden = !isUS;

  const { offices } = school;
  for (const role of [...contactRoles, 'community', 'alumni']) {
    const office = offices[role];
    if (office) {
      const label = office.leader ? `${office.leader.name}, ${office.name}` : office.name;
      listLink(contactsList, label, office.url, office.email || 'Official office page');
    }
  }
  listLink(contactsList, `${school.name} official website`, school.website);
  for (const role of ['counseling', 'international', 'reporting']) {
    if (offices[role]) listLink(resourceList, offices[role].name, offices[role].url);
  }
  resourceList.hidden = !resourceList.children.length;
  for (const event of visibleEvents) {
    listLink(eventList, `${event.title}, ${event.city}`, event.url, `${event.when} · ${event.address}`);
  }
  if (!visibleEvents.length) {
    const item = document.createElement('li');
    item.textContent = isUS ? 'See the directory below for upcoming gatherings and location updates.'
      : 'No nearby remembrance events are listed yet.';
    eventList.append(item);
  }

  updateDraft();
  draftSection.hidden = false;
  draftHeading.focus({ preventScroll: true });
  draftSection.scrollIntoView({ block: 'start' });
}

form.addEventListener('submit', event => {
  event.preventDefault();
  showMatches(!normalizeSearch(queryInput.value));
  if (results.children.length === 1) results.querySelector('button').focus();
});
queryInput.addEventListener('input', () => showMatches());
browse.addEventListener('click', () => showingAll ? closeResults() : showMatches(true));
finder.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !resultPanel.hidden) {
    closeResults();
    queryInput.focus();
  }
  if (event.key === 'ArrowDown' && event.target === queryInput && !resultPanel.hidden) {
    const firstMatch = results.querySelector('button');
    if (firstMatch) {
      event.preventDefault();
      firstMatch.focus();
    }
  }
});
document.addEventListener('click', event => {
  if (!finder.contains(event.target)) closeResults();
});
document.getElementById('school-fields').addEventListener('input', updateDraft);

requestForm.addEventListener('submit', async event => {
  event.preventDefault();
  const schoolName = requestName.value.trim();
  const matches = directory.filter(school => school.searchNames.includes(normalizeSearch(schoolName)));
  if (matches.length === 1) {
    requestStatus.textContent = 'This school is already listed. Here is your campus draft.';
    selectSchool(matches[0]);
    return;
  }
  if (matches.length > 1) {
    queryInput.value = schoolName;
    showMatches();
    queryInput.focus();
    requestStatus.textContent = 'Several campuses match. Choose your campus from the search results above.';
    return;
  }

  const button = requestForm.querySelector('button');
  if (button.disabled) return;
  button.disabled = true;
  requestStatus.textContent = 'Submitting school request…';
  try {
    const response = await fetch('/api/school-request', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ schoolName }),
    });
    if (response.status === 400) {
      requestStatus.textContent = 'Enter the school name and, if needed, its city.';
    } else if (response.ok) {
      requestForm.reset();
      requestStatus.textContent = 'Request received. You can use the general email template or agent prompt while we check the school details.';
    } else {
      throw new Error('School request failed');
    }
  } catch {
    requestStatus.textContent = 'Couldn’t submit your request. Try again or use the options below.';
  } finally {
    button.disabled = false;
  }
});

finder.hidden = false;
requestForm.hidden = false;
fetch('campus-directory.json')
  .then(response => {
    if (!response.ok) throw new Error('Could not load the campus directory');
    return response.json();
  })
  .then(data => {
    eventsById = data.vigils;
    directory = data.schools.map(school => {
      const searchNames = [...new Set([school.name, ...school.aliases].map(normalizeSearch).filter(Boolean))];
      const location = normalizeSearch(`${school.city} ${school.state} ${school.country ?? ''}`);
      const searchWords = [...new Set([...searchNames, location].join(' ').split(' '))];
      return { ...school, searchNames, searchWords };
    }).sort((a, b) => a.name.localeCompare(b.name));
    browse.textContent = `Browse ${directory.length} campuses`;
    if (!resultPanel.hidden) showMatches(showingAll);
  })
  .catch(() => {
    lookupUnavailable = true;
    if (!resultPanel.hidden) showMatches();
  });
