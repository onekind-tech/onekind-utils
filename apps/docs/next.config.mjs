import { createMDX } from 'fumadocs-mdx/next';

const withMDX = createMDX();
const shared = { reactStrictMode: true, agentRules: false, serverExternalPackages: ['typescript'] };

/** What the built site gets from `public/_redirects` and from the copy in the `build` script. */
const development = {
  async redirects() {
    return ['/', '/docs'].map((source) => ({ source, destination: '/docs/prompts', permanent: false }));
  },
  async rewrites() {
    return ['md', 'txt'].map((type) => ({ source: `/docs/:path*.${type}`, destination: `/llms.mdx/docs/:path*.${type}` }));
  },
};

/** The site is built into plain files, in `out`. */
export default withMDX(process.env.NODE_ENV === 'production' ? { ...shared, output: 'export', images: { unoptimized: true } } : { ...shared, ...development });
