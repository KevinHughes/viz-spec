// For tests.

/** Paths that must never be looked up in the Shared folder. */
export const UNSAFE_PATHS = [
  'Shared', 'Shared/', 'Shared//a.webp', 'Shared/a/', 'Shared/./a.webp', 'Shared/../index.json', 'shared/a/../../b.viz',
  'Shared/..', 'Shared\\a.webp', 'Shared/..\\a.webp', '/Shared/a.webp', '//host/Shared/a.webp', 'C:/Shared/a.webp',
  'Shared/C:/a.webp', 'Shared/https://example.com/a.webp', 'https://example.com/Shared/a.webp', 'file:///Shared/a.webp',
  'Shared/a\0.webp', 'Shared/a\n.webp', 'SHARED/a.webp', 'sHared/a.webp', 'Shareda.webp', 'a/Shared/b.webp',
  './Shared/a.webp', '%53hared/a.webp', 'assets/a.webp',
]
