import { source } from '@/lib/source';
import {
  DocsBody,
  DocsDescription,
  DocsPage,
  DocsTitle,
  EditOnGitHub,
  MarkdownCopyButton,
  ViewOptionsPopover,
} from 'fumadocs-ui/layouts/docs/page';
import { notFound } from 'next/navigation';
import { getMDXComponents } from '@/components/mdx';
import type { Metadata } from 'next';
import { createRelativeLink } from 'fumadocs-ui/mdx';
import { contentPath, getPageImageUrl, repoUrl } from '@/lib/shared';

/** The sidebar label above a page, or the name of its package. */
function sectionOf(url: string) {
  for (const folder of source.getPageTree().children) {
    if (folder.type !== 'folder') continue;
    let section = folder.name;
    for (const node of folder.children) {
      if (node.type === 'separator' && node.name) section = node.name;
      if (node.type === 'page' && node.url === url) return section;
    }
  }
}

export default async function Page(props: PageProps<'/docs/[[...slug]]'>) {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  const { body: MDX, toc } = await page.data.load();
  const markdownUrl = `${page.url}.md`;
  const file = `main/${contentPath}/${page.path}`;

  return (
    <DocsPage toc={toc} full={page.data.full}>
      <p className="flex items-center gap-2.5 font-mono text-xs uppercase tracking-[0.18em] text-ink/60">
        <span className="size-[7px] rounded-full bg-accent" />
        {sectionOf(page.url)}
      </p>
      <DocsTitle className="text-[clamp(34px,4vw,48px)] font-medium leading-[1.05] tracking-[-0.04em]">{page.data.title}</DocsTitle>
      <DocsDescription className="mb-0 text-[17px] leading-relaxed text-ink/62">{page.data.description}</DocsDescription>
      <div className="flex flex-row gap-2 items-center pb-4">
        <MarkdownCopyButton markdownUrl={markdownUrl} />
        <ViewOptionsPopover markdownUrl={markdownUrl} githubUrl={`${repoUrl}/blob/${file}`} />
      </div>
      <DocsBody>
        <MDX
          components={getMDXComponents({
            a: createRelativeLink(source, page),
          })}
        />
      </DocsBody>
      <EditOnGitHub href={`${repoUrl}/edit/${file}`} className="w-fit" />
    </DocsPage>
  );
}

export async function generateStaticParams() {
  return source.generateParams();
}

export async function generateMetadata(props: PageProps<'/docs/[[...slug]]'>): Promise<Metadata> {
  const params = await props.params;
  const page = source.getPage(params.slug);
  if (!page) notFound();

  return {
    title: page.data.title,
    description: page.data.description,
    openGraph: {
      images: getPageImageUrl(page).url,
    },
  };
}
