import { createGetUrl } from 'fumadocs-core/source';

export const appName = 'onekind docs';
export const description = 'Small, focused TypeScript packages from onekind.';
/** Where the site lives. Link previews need the full address. */
export const siteUrl = 'https://docs.onekind.tech';
export const docsRoute = '/docs';
export const repoUrl = 'https://github.com/onekind-tech/onekind-utils';
/** The folder of the pages in the repository, for links to the source of a page. */
export const contentPath = 'apps/docs/content/docs';

const getImageUrl = createGetUrl('/og/docs');

export function getPageImageUrl(page: { slugs: string[] }) {
  const segments = [...page.slugs, 'image.png'];

  return { segments, url: getImageUrl(segments) };
}
