import type {
  MarketIndexEntryMetadata,
  MarketLocalizedText,
} from '../../../contract/protocol/market-index.js';
import { uniqueTrimmedStringsOf } from '../../../lib/text.js';

export interface AuthorParts {
  readonly name: string;
  readonly email: string;
}

export interface MarketEntryMeta {
  readonly title?: MarketLocalizedText;
  readonly description?: MarketLocalizedText;
  readonly author?: string;
  readonly homepage?: string;
  readonly metadata: MarketIndexEntryMetadata;
}

export interface AcceptanceCounts {
  readonly total: number;
  readonly checked: number;
  readonly acceptedAt?: string;
}

function recordOf(value: unknown): Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : {};
}

function unitOf(manifest: Readonly<Record<string, unknown>>): string {
  const unit = recordOf(recordOf(manifest['dsh'])['workbench'])['unit'];
  return typeof unit === 'string' ? unit.trim() : '';
}

function titleOf(manifest: Readonly<Record<string, unknown>>): MarketLocalizedText | undefined {
  const title = manifest['title'];
  if (typeof title === 'string') {
    const text = title.trim();
    return text === '' ? undefined : { zh: text };
  }
  if (title === null || typeof title !== 'object' || Array.isArray(title)) return undefined;
  const record = title as Readonly<Record<string, unknown>>;
  const zh = typeof record['zh'] === 'string' ? record['zh'].trim() : '';
  const en = typeof record['en'] === 'string' ? record['en'].trim() : '';
  if (zh === '' && en === '') return undefined;
  return { ...(zh === '' ? {} : { zh }), ...(en === '' ? {} : { en }) };
}

function descriptionOf(manifest: Readonly<Record<string, unknown>>): MarketLocalizedText | undefined {
  const description = typeof manifest['description'] === 'string' ? manifest['description'].trim() : '';
  return description === '' ? undefined : { zh: description };
}

export function authorPartsOf(manifest: unknown): AuthorParts {
  const author = recordOf(manifest)['author'];
  const record = recordOf(author);
  const raw =
    typeof author === 'string'
      ? author.trim()
      : typeof record['name'] === 'string'
        ? record['name'].trim()
        : '';
  const declaredEmail = typeof record['email'] === 'string' ? record['email'].trim() : '';
  const match = /^(.*?)\s*<([^>]*)>/.exec(raw);
  const name = (match === null ? raw : (match[1] ?? '')).trim();
  const email = match === null ? declaredEmail : (match[2] ?? '').trim() || declaredEmail;
  return { name, email };
}

export function authorTextOf(manifest: unknown): string {
  const { name, email } = authorPartsOf(manifest);
  if (name === '') return '';
  return email === '' ? name : `${name} <${email}>`;
}

export function authorNameOf(manifest: unknown): string {
  const author = recordOf(manifest)['author'];
  if (typeof author === 'string') return author.trim();
  const name = recordOf(author)['name'];
  return typeof name === 'string' ? name.trim() : '';
}

export function labelsOfManifest(manifest: unknown): readonly string[] {
  const workbench = recordOf(recordOf(recordOf(manifest)['dsh'])['workbench']);
  return uniqueTrimmedStringsOf(recordOf(workbench['market'])['labels']);
}

export function categoryOfManifest(manifest: unknown): string {
  const workbench = recordOf(recordOf(recordOf(manifest)['dsh'])['workbench']);
  const category = recordOf(workbench['market'])['category'];
  return typeof category === 'string' ? category.trim() : '';
}

export function marketEntryMetaOf(manifest: unknown): MarketEntryMeta {
  const record = recordOf(manifest);
  const author = authorNameOf(record);
  const homepage = typeof record['homepage'] === 'string' ? record['homepage'].trim() : '';
  const keywords = uniqueTrimmedStringsOf(record['keywords']);
  const workbench = recordOf(recordOf(record['dsh'])['workbench']);
  const category = recordOf(workbench['market'])['category'];
  const categoryText = typeof category === 'string' ? category.trim() : '';
  const labels = labelsOfManifest(record);
  const order = recordOf(workbench['card'])['order'];
  const unit = unitOf(record);
  const title = titleOf(record);
  const description = descriptionOf(record);
  return {
    ...(title === undefined ? {} : { title }),
    ...(description === undefined ? {} : { description }),
    ...(author === '' ? {} : { author }),
    ...(homepage === '' ? {} : { homepage }),
    metadata: {
      workbench: true,
      ...(unit === '' ? {} : { unit }),
      ...(categoryText === '' ? {} : { category: categoryText }),
      ...(labels.length === 0 ? {} : { labels }),
      ...(keywords.length === 0 ? {} : { keywords }),
      ...(typeof order === 'number' ? { sortKeys: { order } } : {}),
    },
  };
}

export function acceptanceOfDesign(design: unknown): AcceptanceCounts {
  const record = recordOf(design);
  const rows = Array.isArray(record['acceptance']) ? record['acceptance'] : [];
  const checked = rows.filter(
    (one) => typeof one === 'object' && one !== null && (one as Readonly<Record<string, unknown>>)['checked'] === true,
  ).length;
  const acceptedAt = typeof record['acceptedAt'] === 'string' ? record['acceptedAt'] : undefined;
  return { total: rows.length, checked, ...(acceptedAt === undefined ? {} : { acceptedAt }) };
}
