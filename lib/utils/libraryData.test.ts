import {
  availableOptions,
  bucketOf,
  featureItems,
  filterLibraryItems,
  FORMAT_KEYS,
  LENGTH_KEYS,
  libraryFiltersToQuery,
  normaliseSlug,
  parentCourseSlug,
  parseLibraryFilters,
  pathRequiresAccount,
  sortByFolderPosition,
  storyToLibraryItem,
  THEME_KEYS,
  toggle,
  toLibraryStory,
  type LibraryFilters,
  type LibraryItem,
  type LibraryStory,
} from './libraryData';
import { createLibrarySearch } from './librarySearch';

// filterLibraryItems with the search the library page would build for these items.
const filter = (items: LibraryItem[], filters: LibraryFilters) =>
  filterLibraryItems(items, filters, createLibrarySearch(items, 'en'));

// A Storyblok story, trimmed to the fields the library reads. `content` is loose: the real
// payloads differ per component.
const story = (content: Record<string, unknown>, full_slug = 'video/what-are-boundaries') =>
  ({
    uuid: 'uuid-1',
    full_slug,
    content: { name: 'What are boundaries', ...content },
  }) as unknown as LibraryStory;

describe('storyToLibraryItem', () => {
  describe('courses', () => {
    it('counts the sessions across every week, not the weeks themselves', () => {
      const item = storyToLibraryItem(
        story(
          {
            component: 'Course',
            themes: ['setting-boundaries'],
            weeks: [{ sessions: [{}, {}, {}] }, { sessions: [{}, {}] }],
          },
          'courses/managing-anxiety',
        ),
        'en',
      );

      expect(item.kind).toBe('course');
      expect(item.sessionCount).toBe(5);
      // A course has no format or duration of its own.
      expect(item.format).toBeUndefined();
      expect(item.minutes).toBeUndefined();
    });

    it('reports no sessions rather than NaN when a course has no weeks yet', () => {
      const item = storyToLibraryItem(story({ component: 'Course' }, 'courses/coming-soon'), 'en');

      expect(item.sessionCount).toBe(0);
    });

    // The home page's illustrated card renders this; the library's compact card ignores it.
    it('carries the course illustration on its background', () => {
      const item = storyToLibraryItem(
        story(
          {
            component: 'Course',
            image_with_background: { filename: 'https://a.storyblok.com/c.svg' },
          },
          'courses/managing-anxiety',
        ),
        'en',
      );

      expect(item.imageSrc).toBe('https://a.storyblok.com/c.svg');
    });

    it('leaves the illustration unset when the course has none, so the card falls back', () => {
      expect(
        storyToLibraryItem(story({ component: 'Course' }, 'courses/managing-anxiety'), 'en')
          .imageSrc,
      ).toBeUndefined();
    });
  });

  describe('sessions', () => {
    it.each([
      ['resource_video', 'video'],
      ['resource_audio', 'audio'],
      ['resource_written', 'written'],
      ['resource_activity', 'activity'],
      ['Session', 'video'],
      ['session_iba', 'video'],
    ])('maps the %s component to the %s format', (component, format) => {
      const item = storyToLibraryItem(story({ component }), 'en');

      expect(item.kind).toBe('session');
      expect(item.format).toBe(format);
    });

    it('reads the duration Storyblok stores as free text', () => {
      expect(storyToLibraryItem(story({ duration: '20' }), 'en').minutes).toBe(20);
    });

    // Storyblok's duration is a free-text field editors sometimes leave blank.
    it.each([[''], [undefined], ['0'], ['soon']])(
      'leaves the duration unset when Storyblok has %p, so a length filter cannot match it',
      (duration) => {
        expect(storyToLibraryItem(story({ duration }), 'en').minutes).toBeUndefined();
      },
    );
  });

  it('falls back to a theme so a card never renders untagged', () => {
    expect(storyToLibraryItem(story({ themes: [] }), 'en').themes).toEqual(['healing-journey']);
    expect(storyToLibraryItem(story({ themes: ['staying-safe'] }), 'en').themes).toEqual([
      'staying-safe',
    ]);
  });

  it('maps the pre-rename harm theme slugs to their -abuse replacements', () => {
    expect(
      storyToLibraryItem(story({ themes: ['recognising-harm', 'why-harm-happens'] }), 'en').themes,
    ).toEqual(['recognising-abuse', 'why-abuse-happens']);
  });

  it('flattens a rich-text description to the plain text the card and search need', () => {
    const richText = {
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'Boundaries are' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'yours to set.' }] },
      ],
    };

    expect(storyToLibraryItem(story({ description: richText }), 'en').description).toBe(
      'Boundaries are yours to set.',
    );
  });

  it('keeps a plain-string description as it is', () => {
    expect(storyToLibraryItem(story({ description: 'A short video.' }), 'en').description).toBe(
      'A short video.',
    );
  });

  it('strips the locale prefix from the href so links do not repeat it', () => {
    expect(storyToLibraryItem(story({}, 'de/shorts/what-are-boundaries'), 'de').href).toBe(
      '/shorts/what-are-boundaries',
    );
    expect(storyToLibraryItem(story({}, 'shorts/what-are-boundaries'), 'en').href).toBe(
      '/shorts/what-are-boundaries',
    );
  });

  it('drops the trailing slash Storyblok puts on course slugs, which Next would only redirect', () => {
    expect(
      storyToLibraryItem(story({ component: 'Course' }, 'courses/managing-anxiety/'), 'en').href,
    ).toBe('/courses/managing-anxiety');
    expect(
      storyToLibraryItem(story({ component: 'Course' }, 'de/courses/managing-anxiety/'), 'de').href,
    ).toBe('/courses/managing-anxiety');
  });
});

describe('toLibraryStory', () => {
  it('keeps only the fields the library reads', () => {
    const projected = toLibraryStory({
      uuid: 'uuid-1',
      full_slug: 'courses/managing-anxiety/',
      published_at: '2025-09-02T10:00:00.000Z',
      id: 12345,
      content: {
        name: 'Managing anxiety',
        component: 'Course',
        description: 'A course.',
        themes: ['healing-journey'],
        duration: '12',
        languages: ['default'],
        included_for_partners: ['Public'],
        coming_soon: false,
        weeks: [{ sessions: ['session-uuid'] }],
        video_transcript: { type: 'doc', content: ['…a very large document…'] },
        bonus: ['…blocks…'],
        activity: ['…blocks…'],
        seo_description: 'Managing anxiety after trauma.',
        seo_keywords: 'anxiety, panic attacks',
        seo_title: 'Dropped too.',
      },
    } as unknown as Parameters<typeof toLibraryStory>[0]);

    expect(projected).toEqual({
      uuid: 'uuid-1',
      full_slug: 'courses/managing-anxiety/',
      published_at: '2025-09-02T10:00:00.000Z',
      content: {
        name: 'Managing anxiety',
        component: 'Course',
        description: 'A course.',
        seo_description: 'Managing anxiety after trauma.',
        seo_keywords: 'anxiety, panic attacks',
        themes: ['healing-journey'],
        duration: '12',
        languages: ['default'],
        included_for_partners: ['Public'],
        coming_soon: false,
        // Session uuids only.
        weeks: [{ sessions: ['session-uuid'] }],
      },
    });
  });

  it('survives a story missing the optional fields', () => {
    const projected = toLibraryStory({
      uuid: 'uuid-2',
      full_slug: 'video/a-short',
      content: { name: 'A short', component: 'resource_video' },
    } as unknown as Parameters<typeof toLibraryStory>[0]);

    expect(projected.content.name).toBe('A short');
    expect(projected.content.weeks).toBeUndefined();
    expect(storyToLibraryItem(projected, 'en').themes).toEqual(['healing-journey']);
  });
});

describe('parentCourseSlug', () => {
  it('reads the parent course off a lesson path', () => {
    expect(parentCourseSlug('courses/managing-anxiety/what-is-anxiety')).toBe(
      'courses/managing-anxiety',
    );
  });

  it('normalises the slashes Storyblok is inconsistent about', () => {
    // Courses come back with a trailing slash, lessons without one, and either can arrive with a
    // leading one.
    expect(parentCourseSlug('/courses/managing-anxiety/what-is-anxiety/')).toBe(
      'courses/managing-anxiety',
    );
    expect(normaliseSlug('/courses/managing-anxiety/')).toBe('courses/managing-anxiety');
  });

  it('keeps the locale prefix, which a lesson and its course both carry', () => {
    expect(parentCourseSlug('de/courses/managing-anxiety/what-is-anxiety')).toBe(
      'de/courses/managing-anxiety',
    );
  });
});

describe('sortByFolderPosition', () => {
  const course = (slug: string, parent_id: number | null) => ({ slug, parent_id });
  const folder = (id: number, position: number) => ({ id, is_folder: true, position });
  const slugs = (stories: { slug: string }[]) => stories.map((story) => story.slug);

  it('orders course start pages by their folder position', () => {
    const stories = [course('healing', 1), course('society', 2), course('recovering', 3)];
    const links = [folder(1, 70), folder(2, 60), folder(3, 10)];

    expect(slugs(sortByFolderPosition(stories, links))).toEqual([
      'recovering',
      'society',
      'healing',
    ]);
  });

  it('puts stories with an unlisted folder last, in their incoming order', () => {
    const stories = [course('orphan-a', 9), course('rootless', null), course('listed', 1)];

    expect(slugs(sortByFolderPosition(stories, [folder(1, 0)]))).toEqual([
      'listed',
      'orphan-a',
      'rootless',
    ]);
  });

  it('only reads folder links', () => {
    const stories = [course('a', 1), course('b', 2)];
    const links = [folder(1, 20), folder(2, 10), { id: 1, is_folder: false, position: -100 }];

    expect(slugs(sortByFolderPosition(stories, links))).toEqual(['b', 'a']);
  });

  it('keeps the incoming order without links, and leaves the input untouched', () => {
    const stories = [course('a', 1), course('b', 2)];

    expect(slugs(sortByFolderPosition(stories, []))).toEqual(['a', 'b']);
    expect(slugs(sortByFolderPosition(stories, [folder(1, 20), folder(2, 10)]))).toEqual([
      'b',
      'a',
    ]);
    expect(slugs(stories)).toEqual(['a', 'b']);
  });
});

// A conservative floor: every course lesson path reads as needing an account. AuthGuard no longer
// blocks session pages — the session page itself opens the first lesson of a Public course — and
// useLibraryItems lifts the badge for those first lessons via `freeFirstSessionUuids`. Resources
// carry `login_required` on the story, so they are not path-gated here.
describe('pathRequiresAccount', () => {
  it.each([
    ['/courses/managing-anxiety', false, 'a course overview is public'],
    ['/video/what-are-boundaries', false, 'a resource is gated by login_required, not its path'],
    ['/courses/managing-anxiety/what-is-anxiety', true, 'a course lesson needs an account'],
  ])('%s → %s (%s)', (path, expected) => {
    expect(pathRequiresAccount(path)).toBe(expected);
  });
});

describe('storyToLibraryItem account requirement', () => {
  // A translated course lesson's full_slug carries its locale (`de/courses/…`). The requirement is
  // read from the app path, after the locale has been stripped — otherwise every non-English
  // lesson card would look public.
  it('reads the course-lesson requirement past a locale prefix', () => {
    expect(
      storyToLibraryItem(
        story({ component: 'Session' }, 'de/courses/managing-anxiety/what-is-anxiety'),
        'de',
      ).requiresAccount,
    ).toBe(true);
    expect(
      storyToLibraryItem(story({ component: 'Course' }, 'de/courses/managing-anxiety'), 'de')
        .requiresAccount,
    ).toBe(false);
  });

  it('drops the requirement for a course lesson in freeFirstSessionUuids', () => {
    const lesson = story({ component: 'Session' }, 'courses/managing-anxiety/what-is-anxiety');
    expect(storyToLibraryItem(lesson, 'en').requiresAccount).toBe(true);
    expect(storyToLibraryItem(lesson, 'en', new Set([lesson.uuid])).requiresAccount).toBe(false);
    expect(storyToLibraryItem(lesson, 'en', new Set(['some-other-uuid'])).requiresAccount).toBe(
      true,
    );
  });

  // Resources aren't gated by path — the badge reads the story's own `login_required`.
  it('reads the requirement from login_required for a resource', () => {
    expect(
      storyToLibraryItem(
        story({ component: 'resource_activity', login_required: true }, 'activity/thought-diaries'),
        'en',
      ).requiresAccount,
    ).toBe(true);
    expect(
      storyToLibraryItem(
        story({ component: 'resource_written', login_required: false }, 'written/a-piece'),
        'en',
      ).requiresAccount,
    ).toBe(false);
  });
});

describe('bucketOf', () => {
  it.each([
    [5, 'under10'],
    [9, 'under10'],
    [10, '10to20'],
    [20, '10to20'],
    [21, 'over20'],
  ])('puts %i minutes in the %s bucket', (minutes, bucket) => {
    expect(bucketOf(minutes)).toBe(bucket);
  });
});

describe('availableOptions', () => {
  it('offers only the options in use, in the standard order', () => {
    expect(
      availableOptions(THEME_KEYS, ['staying-safe', 'recognising-abuse', 'staying-safe'], []),
    ).toEqual(['recognising-abuse', 'staying-safe']);
  });

  it('ignores items without a value', () => {
    expect(availableOptions(LENGTH_KEYS, [undefined, 'over20'], [])).toEqual(['over20']);
  });

  it('keeps a selected option with no items so it can be turned off', () => {
    expect(availableOptions(FORMAT_KEYS, ['video'], ['written'])).toEqual(['written', 'video']);
  });

  it('offers nothing when no item uses any option', () => {
    expect(availableOptions(FORMAT_KEYS, [undefined], [])).toEqual([]);
  });
});

describe('featureItems', () => {
  const item = (id: string) => ({ id }) as LibraryItem;
  const items = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map(item);
  const ids = (list: LibraryItem[]) => list.map((entry) => entry.id);

  it('moves the picks to the front in the picked order, keeping the rest in order', () => {
    const result = featureItems(items, ['e', 'b']);

    expect(ids(result.items)).toEqual(['e', 'b', 'a', 'c', 'd', 'f', 'g']);
    expect([...result.featuredIds]).toEqual(['e', 'b']);
  });

  it('skips picks the viewer cannot see, without leaving a gap', () => {
    expect(ids(featureItems(items, ['not-in-locale', 'c']).items)).toEqual([
      'c',
      'a',
      'b',
      'd',
      'e',
      'f',
      'g',
    ]);
  });

  it('caps the featured items at five, counting only visible picks', () => {
    const result = featureItems(items, ['hidden', 'g', 'f', 'e', 'd', 'c', 'b']);

    expect(ids(result.items).slice(0, 5)).toEqual(['g', 'f', 'e', 'd', 'c']);
    expect(ids(result.items).slice(5)).toEqual(['a', 'b']);
    expect(result.featuredIds.size).toBe(5);
  });

  it('ignores a pick made twice', () => {
    expect(ids(featureItems(items, ['c', 'c']).items)).toEqual(['c', 'a', 'b', 'd', 'e', 'f', 'g']);
  });

  it('keeps the default order with no picks', () => {
    expect(ids(featureItems(items, undefined).items)).toEqual(ids(items));
    expect(ids(featureItems(items, []).items)).toEqual(ids(items));
    expect(featureItems(items, undefined).featuredIds.size).toBe(0);
  });

  it('keeps featured items first through filters, and between equally relevant search results', () => {
    const lesson = (id: string, title: string) =>
      ({ id, kind: 'session', themes: ['healing-journey'], title, description: '' }) as LibraryItem;
    const featured = featureItems(
      [lesson('x', 'Fear in the body'), lesson('y', 'Body image'), lesson('z', 'Anger')],
      ['y'],
    ).items;
    const filters: LibraryFilters = {
      keyword: '',
      kind: 'all',
      themes: ['healing-journey'],
      formats: [],
      lengths: [],
    };

    expect(ids(filter(featured, filters))).toEqual(['y', 'x', 'z']);
    expect(ids(filter(featured, { ...filters, keyword: 'body' }))).toEqual(['y', 'x']);
  });
});

describe('toggle', () => {
  it('adds a value that is absent and removes one that is present', () => {
    expect(toggle(['audio'], 'video')).toEqual(['audio', 'video']);
    expect(toggle(['audio', 'video'], 'audio')).toEqual(['video']);
  });

  it('does not mutate the list it is given', () => {
    const formats = ['audio'];
    toggle(formats, 'video');

    expect(formats).toEqual(['audio']);
  });
});

describe('filterLibraryItems', () => {
  const item = (overrides: Partial<LibraryItem>): LibraryItem => ({
    id: 'uuid',
    kind: 'session',
    themes: ['healing-journey'],
    title: 'A session',
    description: '',
    href: '/shorts/a-session',
    format: 'video',
    minutes: 5,
    requiresAccount: false,
    ...overrides,
  });

  const course = item({ id: 'course', kind: 'course', format: undefined, minutes: undefined });
  const audio = item({ id: 'audio', format: 'audio', minutes: 25 });
  const video = item({ id: 'video', format: 'video', minutes: 5 });
  // Course lessons come out of Storyblok with no duration.
  const lesson = item({ id: 'lesson', minutes: undefined, courseTitle: 'Managing anxiety' });

  const items = [course, audio, video, lesson];
  const noFilters: LibraryFilters = {
    keyword: '',
    kind: 'all',
    themes: [],
    formats: [],
    lengths: [],
  };
  const idsFrom = (filters: Partial<LibraryFilters>) =>
    filter(items, { ...noFilters, ...filters }).map((i) => i.id);

  it('returns everything when no filter is set', () => {
    expect(idsFrom({})).toEqual(['course', 'audio', 'video', 'lesson']);
  });

  it('narrows to courses, or to sessions, by kind', () => {
    expect(idsFrom({ kind: 'course' })).toEqual(['course']);
    expect(idsFrom({ kind: 'session' })).toEqual(['audio', 'video', 'lesson']);
  });

  it('widens within the format group and excludes courses, which have no format', () => {
    expect(idsFrom({ formats: ['audio'] })).toEqual(['audio']);
    expect(idsFrom({ formats: ['audio', 'video'] })).toEqual(['audio', 'video', 'lesson']);
  });

  it('excludes items of unknown length whenever a length is chosen', () => {
    // The lesson is a video, but no bucket can claim it.
    expect(idsFrom({ lengths: ['under10'] })).toEqual(['video']);
    expect(idsFrom({ lengths: ['over20'] })).toEqual(['audio']);
    expect(idsFrom({ lengths: ['under10', 'over20'] })).toEqual(['audio', 'video']);
    expect(idsFrom({ lengths: ['10to20'] })).toEqual([]);
  });

  it('combines groups with AND', () => {
    expect(idsFrom({ formats: ['video'], lengths: ['under10'] })).toEqual(['video']);
    expect(idsFrom({ kind: 'course', formats: ['video'] })).toEqual([]);
  });

  it('matches a theme when the item carries it among several', () => {
    const multi = item({ id: 'multi', themes: ['staying-safe', 'healing-journey'] });

    expect(filter([multi], { ...noFilters, themes: ['staying-safe'] })).toHaveLength(1);
    expect(filter([multi], { ...noFilters, themes: ['why-abuse-happens'] })).toEqual([]);
  });

  it('searches the title and the description, ignoring case and surrounding space', () => {
    const anxiety = item({ id: 'anxiety', title: 'Managing anxiety', description: '' });
    const boundaries = item({ id: 'boundaries', title: 'Boundaries', description: 'Feeling calm' });
    const both = [anxiety, boundaries];

    expect(filter(both, { ...noFilters, keyword: '  ANXIETY ' })).toEqual([anxiety]);
    expect(filter(both, { ...noFilters, keyword: 'calm' })).toEqual([boundaries]);
    expect(filter(both, { ...noFilters, keyword: 'nothing here' })).toEqual([]);
  });

  it('puts title matches ahead of description-only ones', () => {
    // Storyblok order would put the description match first.
    const mentions = item({ id: 'mentions', title: 'Feeling calm', description: 'On boundaries' });
    const named = item({ id: 'named', title: 'What are boundaries', description: '' });

    expect(
      filter([mentions, named], { ...noFilters, keyword: 'boundaries' }).map((i) => i.id),
    ).toEqual(['named', 'mentions']);
  });

  it('leaves the order alone when there is no keyword', () => {
    expect(idsFrom({ kind: 'session' })).toEqual(['audio', 'video', 'lesson']);
  });

  it('keeps Storyblok order among items that match the keyword equally', () => {
    const first = item({ id: 'first', title: 'Boundaries at work' });
    const second = item({ id: 'second', title: 'Boundaries with family' });

    expect(
      filter([first, second], { ...noFilters, keyword: 'boundaries' }).map((i) => i.id),
    ).toEqual(['first', 'second']);
  });
});

describe('library filters <-> URL query', () => {
  const empty: LibraryFilters = { keyword: '', kind: 'all', themes: [], formats: [], lengths: [] };

  it('drops defaults and keeps set filters', () => {
    expect(libraryFiltersToQuery(empty)).toBe('');
    expect(
      libraryFiltersToQuery({
        keyword: '  somatics ',
        kind: 'session',
        themes: ['staying-safe', 'healing-journey'],
        formats: ['audio'],
        lengths: ['under10'],
      }),
    ).toBe(
      'q=somatics&type=session&theme=staying-safe%2Chealing-journey&format=audio&length=under10',
    );
  });

  it('round-trips a filter state through the query string', () => {
    const filters: LibraryFilters = {
      keyword: 'calm',
      kind: 'course',
      themes: ['setting-boundaries'],
      formats: ['written', 'video'],
      lengths: ['10to20', 'over20'],
    };

    expect(parseLibraryFilters(new URLSearchParams(libraryFiltersToQuery(filters)))).toEqual(
      filters,
    );
  });

  it('ignores unknown or malformed keys', () => {
    expect(
      parseLibraryFilters(new URLSearchParams('type=nonsense&theme=not-real,staying-safe&foo=bar')),
    ).toEqual({ ...empty, themes: ['staying-safe'] });
  });

  it('accepts the pre-rename harm theme slugs in a deep link', () => {
    expect(
      parseLibraryFilters(new URLSearchParams('theme=recognising-harm,why-harm-happens')),
    ).toEqual({ ...empty, themes: ['recognising-abuse', 'why-abuse-happens'] });
  });
});
