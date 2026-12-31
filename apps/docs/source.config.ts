import { defineConfig } from 'fumadocs-mdx/config';
import { remarkAutoTypeTable } from 'fumadocs-typescript';
import { transformerTwoslash } from 'fumadocs-twoslash';
import { rehypeCodeDefaultOptions } from 'fumadocs-core/mdx-plugins';

export default defineConfig({
  mdxOptions: {
    // pnpm first. These only convert `npm i <package>`, the one command the docs use.
    remarkNpmOptions: {
      packageManagers: [
        { name: 'pnpm', command: (cmd) => cmd.replace('npm i ', 'pnpm add ') },
        { name: 'npm', command: (cmd) => cmd },
        { name: 'yarn', command: (cmd) => cmd.replace('npm i ', 'yarn add ') },
        { name: 'bun', command: (cmd) => cmd.replace('npm i ', 'bun add ') },
      ],
    },
    // Demos have no text to find.
    remarkStructureOptions: {
      types: (node) => ['heading', 'paragraph', 'blockquote', 'table'].includes(node.type)
        || (node.type === 'mdxJsxFlowElement' && !['LiveDemo', 'BloopPlayground', 'Cast', 'Stage'].includes(node.name ?? '')),
    },
    remarkPlugins: [remarkAutoTypeTable],
    rehypeCodeOptions: {
      themes: { light: 'vesper', dark: 'vesper' },
      transformers: [
        ...(rehypeCodeDefaultOptions.transformers ?? []),
        transformerTwoslash({ twoslashOptions: { compilerOptions: { types: ['node'], strict: true } } }),
      ],
    },
  },
});
