# onekind-utils

Small, focused TypeScript packages for building developer tools, by [onekind](https://onekind.tech).

Each package does one job, brings few or no dependencies, and is published and versioned on its own, so you install only what you need.

## Packages

### [@onekind/prompts](packages/prompts)

Command-line prompts where the wizard is a sentence. Each answer becomes a word in it, any word can be edited, and the finished wizard folds into one line.

**One sentence, from question to finished work**

![A sentence being filled in, edited, run and folded into one line](apps/demo/demo.gif)

**A longer wizard that branches, and works between questions**

![A setup wizard with several steps, each keeping its answers on screen](apps/demo/demo-setup.gif)

```ts
import { ask } from '@onekind/prompts';

const answers = await ask('Create a {lang} app, deployed {target}', {
  lang: ['TypeScript', 'JavaScript'],
  target: { vercel: 'to Vercel', none: 'nowhere' },
});

answers.lang; // 'TypeScript' | 'JavaScript'
```

[Overview](packages/prompts) · [Documentation](https://docs.onekind.tech/docs/prompts)

### [@onekind/bloop](packages/bloop)

Animated 3D characters for React and for any page, with configurable colours, materials, faces and text.

![Twelve characters in different shapes, colours and materials](apps/bloop/bloop.png)

```tsx
import { Character } from '@onekind/bloop';
import '@onekind/bloop/skins';

<Character type="computer" color="#438bff" skin="fuzzy" expression="happy" />
<Character type="clover" color="#e052ae" skin="knit" eyes="odd" />
<Character type="walkie" color="#17b392" accent="#4ff0f0" motion="working" />
```

[Overview](packages/bloop) · [Documentation](https://docs.onekind.tech/docs/bloop)

## Contributing

Bugs and ideas are welcome in [issues](https://github.com/onekind-tech/onekind-utils/issues). To work on the code, start with the [development guide](DEVELOPMENT.md).

## Licence

[MIT](LICENSE)
