import { PROGRESS_STATUS } from '@/lib/constants/enums';
import { getDefaultFullSlug } from '@/lib/utils/getDefaultFullSlug';
import type { LibrarySearch } from '@/lib/utils/librarySearch';
import { ISbStoryData } from '@storyblok/react/rsc';

const COURSE_COMPONENT = 'Course';

// A "session" is a course lesson or a standalone video/audio resource.
export type Kind = 'course' | 'session';

export type KindFilter = 'all' | Kind;

export const KIND_KEYS: KindFilter[] = ['all', 'course', 'session'];

export type Format = 'audio' | 'written' | 'video' | 'activity' | 'grounding';

export type ContentType = 'course' | Format;

export type ThemeKey =
  | 'recognising-abuse'
  | 'why-abuse-happens'
  | 'body-after-trauma'
  | 'setting-boundaries'
  | 'healing-journey'
  | 'staying-safe';

export const THEME_KEYS: ThemeKey[] = [
  'recognising-abuse',
  'why-abuse-happens',
  'body-after-trauma',
  'setting-boundaries',
  'healing-journey',
  'staying-safe',
];

// Some published stories and older `?theme=` deep links use `recognising-harm` / `why-harm-happens`
// for these two themes; map them to the current slugs so labels and filters resolve.
const LEGACY_THEME_KEYS: Record<string, ThemeKey> = {
  'recognising-harm': 'recognising-abuse',
  'why-harm-happens': 'why-abuse-happens',
};

function canonicalTheme(theme: string): string {
  return LEGACY_THEME_KEYS[theme] ?? theme;
}

export type LengthBucket = 'under10' | '10to20' | 'over20';
export const LENGTH_KEYS: LengthBucket[] = ['under10', '10to20', 'over20'];

export const FORMAT_KEYS: Format[] = ['audio', 'written', 'video', 'activity'];

export interface LibraryItem {
  id: string; // Storyblok uuid
  kind: Kind;
  themes: ThemeKey[];
  title: string;
  description: string;
  seoDescription?: string;
  keywords?: string; // comma-separated search terms and synonyms, never shown
  href: string; // resolved, locale-aware app path
  format?: Format;
  minutes?: number; // absent on course lessons
  courseTitle?: string;
  // A resource listed by more than one visible course: labelled with a count, searchable by each title.
  courseTitles?: string[];
  sessionCount?: number; // courses only
  progress?: 'started' | 'completed';
  imageSrc?: string;
  requiresAccount: boolean;
}

// A Storyblok story trimmed to the fields the library reads.
export interface LibraryStory {
  uuid: string;
  full_slug: string;
  published_at?: string | null;
  content: {
    name: string;
    component?: string;
    description?: unknown; // plain string on a course, rich-text document on a resource
    seo_description?: string;
    seo_keywords?: string;
    themes?: string[];
    duration?: unknown; // free-text minutes
    languages?: string[];
    included_for_partners?: string[];
    coming_soon?: boolean;
    weeks?: { sessions?: unknown[] }[];
    sessions?: unknown[]; // a modular course's resource uuids
    image_with_background?: { filename?: string };
    login_required?: boolean; // only on video/audio/written/activity blocks
  };
}

export function toLibraryStory(story: ISbStoryData): LibraryStory {
  const {
    name,
    component,
    description,
    seo_description,
    seo_keywords,
    themes,
    duration,
    languages,
    included_for_partners,
    coming_soon,
    weeks,
    sessions,
    image_with_background,
    login_required,
  } = story.content;

  return {
    uuid: story.uuid,
    full_slug: story.full_slug,
    published_at: story.published_at,
    content: {
      name,
      component,
      description,
      seo_description,
      seo_keywords,
      themes,
      duration,
      languages,
      included_for_partners,
      coming_soon,
      weeks,
      sessions,
      image_with_background,
      login_required,
    },
  };
}

// The resource uuids a modular course lists. Library fetches leave the relation unresolved, so these
// are bare uuids; empty for a course built from weeks.
export function courseResourceUuids(story: LibraryStory): string[] {
  return (story.content.sessions ?? []).filter((uuid): uuid is string => typeof uuid === 'string');
}

export interface StoryblokFolderLink {
  id: number;
  is_folder: boolean;
  position: number;
}

// A course story is its folder's start page, so its own `position` never varies; editors order
// courses by dragging the folders. Stories in an unlisted folder sort last.
export function sortByFolderPosition<T extends { parent_id: number | null }>(
  stories: T[],
  links: StoryblokFolderLink[],
): T[] {
  const folderPositions = new Map(
    links.filter((link) => link.is_folder).map((link) => [link.id, link.position]),
  );
  const positionOf = (story: T) =>
    folderPositions.get(story.parent_id ?? -1) ?? Number.MAX_SAFE_INTEGER;
  return [...stories].sort((a, b) => positionOf(a) - positionOf(b));
}

export interface LibraryStories {
  courses: LibraryStory[];
  // Lessons nested inside a course (Session / session_iba blocks), surfaced as single sessions.
  courseSessions: LibraryStory[];
  // Every standalone resource, flattened across the format folders (audio, video, written, activity).
  resources: LibraryStory[];
}

const FORMAT_BY_COMPONENT: Record<string, Format> = {
  resource_video: 'video',
  resource_audio: 'audio',
  resource_written: 'written',
  resource_activity: 'activity',
  Session: 'video',
  session_iba: 'video',
};

const DEFAULT_THEME: ThemeKey = 'healing-journey';

function themesForStory(story: LibraryStory): ThemeKey[] {
  const themes = story.content.themes;
  return Array.isArray(themes) && themes.length
    ? (themes.map(canonicalTheme) as ThemeKey[])
    : [DEFAULT_THEME];
}

export function parseMinutes(duration: unknown): number | undefined {
  const minutes = Number(duration);
  return Number.isFinite(minutes) && minutes > 0 ? minutes : undefined;
}

export function toPlainText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (!value || typeof value !== 'object') return '';
  const node = value as { text?: string; content?: unknown[] };
  if (typeof node.text === 'string') return node.text;
  if (Array.isArray(node.content)) {
    return node.content.map(toPlainText).join(' ').replace(/\s+/g, ' ').trim();
  }
  return '';
}

// A conservative floor for content whose story carries no `login_required` field: a course lesson
// (`courses/<course>/<session>`). The session page opens the first lesson of a Public course to
// logged-out visitors, and `useLibraryItems` lifts the badge for those via `freeFirstSessionUuids`.
// Takes an app path, not a Storyblok `full_slug` — a translated slug is locale-prefixed
// (`de/courses/…`), hiding the head. Every resource format now carries `login_required` on the
// story, so resources are gated by that field alone.
export function pathRequiresAccount(path: string): boolean {
  const segments = normaliseSlug(path).split('/');
  return segments[0] === 'courses' && segments.length > 2;
}

export function storyToLibraryItem(
  story: LibraryStory,
  locale: string,
  freeFirstSessionUuids?: Set<string>,
): LibraryItem {
  const content = story.content;
  const href = getDefaultFullSlug(normaliseSlug(story.full_slug), locale);
  const base = {
    id: story.uuid,
    themes: themesForStory(story),
    title: content.name,
    description: toPlainText(content.description),
    seoDescription: content.seo_description || undefined,
    keywords: content.seo_keywords || undefined,
    href,
    // Resources carry `login_required` on the story; course lessons fall back to `pathRequiresAccount`.
    requiresAccount:
      (pathRequiresAccount(href) || content.login_required === true) &&
      !freeFirstSessionUuids?.has(story.uuid),
  };

  if (content.component === COURSE_COMPONENT) {
    const weeks = (content.weeks ?? []) as { sessions?: unknown[] }[];
    const resourceCount = courseResourceUuids(story).length;
    return {
      ...base,
      kind: 'course',
      sessionCount:
        resourceCount || weeks.reduce((total, week) => total + (week.sessions?.length ?? 0), 0),
      imageSrc: content.image_with_background?.filename,
    };
  }

  return {
    ...base,
    kind: 'session',
    format: FORMAT_BY_COMPONENT[content.component ?? ''] ?? 'video',
    minutes: parseMinutes(content.duration),
  };
}

export function bucketOf(minutes: number): LengthBucket {
  if (minutes < 10) return 'under10';
  if (minutes <= 20) return '10to20';
  return 'over20';
}

// Storyblok returns course slugs with a trailing slash and lesson slugs without one.
export function normaliseSlug(fullSlug: string): string {
  return fullSlug.replace(/^\/+|\/+$/g, '');
}

export function parentCourseSlug(lessonFullSlug: string): string {
  return normaliseSlug(lessonFullSlug).split('/').slice(0, -1).join('/');
}

export interface LibraryFilters {
  keyword: string;
  kind: KindFilter;
  themes: ThemeKey[];
  formats: Format[];
  lengths: LengthBucket[];
}

// AND across groups, OR within a group. A keyword ranks matches by relevance, keeping the incoming
// order between equal scores.
export function filterLibraryItems(
  items: LibraryItem[],
  filters: LibraryFilters,
  search: LibrarySearch,
): LibraryItem[] {
  const { keyword, kind, themes, formats, lengths } = filters;
  const scores = keyword.trim() ? search(keyword) : null;

  const matches = items.filter((item) => {
    if (kind !== 'all' && item.kind !== kind) return false;
    if (themes.length && !item.themes.some((theme) => themes.includes(theme))) return false;
    if (scores && !scores.has(item.id)) return false;

    if (formats.length && (item.format == null || !formats.includes(item.format))) return false;
    if (lengths.length && (item.minutes == null || !lengths.includes(bucketOf(item.minutes))))
      return false;

    return true;
  });

  if (!scores) return matches;

  return matches.sort((a, b) => (scores.get(b.id) ?? 0) - (scores.get(a.id) ?? 0));
}

// The filter options to offer: those used by any item the viewer can access, worked out before
// filtering so other filters don't change them. A selected option stays so it can be turned off.
export function availableOptions<T extends string>(
  keys: readonly T[],
  used: (T | undefined)[],
  selected: readonly T[],
): T[] {
  const offered = new Set<T | undefined>([...used, ...selected]);
  return keys.filter((key) => offered.has(key));
}

const MAX_FEATURED_ITEMS = 5;

// Picks this viewer can't see are skipped; the cap holds even if Storyblok allows more.
export function featureItems(
  items: LibraryItem[],
  featuredContent: string[] | undefined,
): { items: LibraryItem[]; featuredIds: Set<string> } {
  const byId = new Map(items.map((item) => [item.id, item]));
  const featured = [...new Set(featuredContent ?? [])]
    .map((id) => byId.get(id))
    .filter((item): item is LibraryItem => Boolean(item))
    .slice(0, MAX_FEATURED_ITEMS);
  const featuredIds = new Set(featured.map((item) => item.id));

  return {
    items: [...featured, ...items.filter((item) => !featuredIds.has(item.id))],
    featuredIds,
  };
}

export function toggle<T>(list: T[], value: T): T[] {
  return list.includes(value) ? list.filter((v) => v !== value) : [...list, value];
}

// Filter state <-> URL query. Param names match the existing deep links (`type`, `theme`, `format`).
export function libraryFiltersToQuery(filters: LibraryFilters): string {
  const params = new URLSearchParams();
  const keyword = filters.keyword.trim();
  if (keyword) params.set('q', keyword);
  if (filters.kind !== 'all') params.set('type', filters.kind);
  if (filters.themes.length) params.set('theme', filters.themes.join(','));
  if (filters.formats.length) params.set('format', filters.formats.join(','));
  if (filters.lengths.length) params.set('length', filters.lengths.join(','));
  return params.toString();
}

export function parseLibraryFilters(params: URLSearchParams): LibraryFilters {
  const list = <T extends string>(key: string, allowed: readonly T[]): T[] => {
    const raw = (params.get(key)?.split(',') ?? []).map(canonicalTheme);
    return allowed.filter((value) => raw.includes(value));
  };
  return {
    keyword: params.get('q') ?? '',
    kind: KIND_KEYS.find((key) => key === params.get('type')) ?? 'all',
    themes: list('theme', THEME_KEYS),
    formats: list('format', FORMAT_KEYS),
    lengths: list('length', LENGTH_KEYS),
  };
}

// `progress` is a translation key ('started'); analytics reports a PROGRESS_STATUS ('Started').
export const PROGRESS_STATUS_BY_ITEM_PROGRESS: Record<
  NonNullable<LibraryItem['progress']> | 'none',
  PROGRESS_STATUS
> = {
  started: PROGRESS_STATUS.STARTED,
  completed: PROGRESS_STATUS.COMPLETED,
  none: PROGRESS_STATUS.NOT_STARTED,
};
