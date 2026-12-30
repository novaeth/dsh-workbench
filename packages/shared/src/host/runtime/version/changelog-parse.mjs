import dayjs from 'dayjs';

const VERSION_HEADING = /^##[ \t]+\[?v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)\]?[ \t]*(?:-[ \t]*.*)?$/;
const ANY_SECTION = /^##[ \t]/;

export function normalizeChangelogText(text) {
  return String(text ?? '').replace(/\r\n?/g, '\n');
}

export function changelogDateOf(value = new Date()) {
  return dayjs(value).format('YYYY-MM-DD');
}

export function changelogVersion(value) {
  return String(value ?? '')
    .trim()
    .replace(/^v/, '');
}

export function changelogLines(text) {
  return normalizeChangelogText(text).split('\n');
}

export function isChangelogHeading(row) {
  return ANY_SECTION.test(row);
}

export function changelogHeadingVersion(row) {
  const match = VERSION_HEADING.exec(String(row ?? ''));
  return match === null ? '' : changelogVersion(match[1] ?? '');
}

export function changelogBodyOf(rows) {
  return rows.join('\n').trim();
}

function sectionEndOf(rows, from) {
  for (let next = from + 1; next < rows.length; next += 1) {
    if (ANY_SECTION.test(rows[next] ?? '')) return next;
  }
  return rows.length;
}

export function changelogSections(text) {
  const rows = changelogLines(text);
  const sections = [];
  for (let index = 0; index < rows.length; index += 1) {
    const version = changelogHeadingVersion(rows[index]);
    if (version === '') continue;
    sections.push({ version, line: index + 1, rows: rows.slice(index + 1, sectionEndOf(rows, index)) });
  }
  return sections;
}

export function changelogSectionRows(text, version) {
  const wanted = changelogVersion(version);
  return changelogSections(text).find((one) => one.version === wanted)?.rows;
}

export function changelogSectionBody(text, version) {
  const rows = changelogSectionRows(text, version);
  return rows === undefined ? undefined : changelogBodyOf(rows);
}

export function changelogHasContent(rows) {
  return rows.some((row) => {
    const text = row.trim();
    return text !== '' && !text.startsWith('#') && !text.startsWith('<!--') && !/^`[^`]*`$/.test(text);
  });
}

export function changelogHasEntry(text, version) {
  const body = changelogSectionBody(text, version);
  if (body === undefined) return false;
  return changelogHasContent(body.split('\n'));
}

export function changelogSectionRange(rows, version) {
  const wanted = changelogVersion(version);
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index] ?? '';
    if (!ANY_SECTION.test(row)) continue;
    if (changelogHeadingVersion(row) !== wanted) continue;
    return { start: index, end: sectionEndOf(rows, index) };
  }
  return undefined;
}
