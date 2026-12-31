# @onekind/bloop

Animated 3D characters for React, and for any other page as an HTML element. Choose a body, a colour, a material and a mood.

![Twelve characters in different shapes, colours and materials](https://raw.githubusercontent.com/onekind-tech/onekind-utils/main/apps/bloop/bloop.png)

- **Nothing to host.** Bodies, faces and materials are drawn from maths and shaders. There are no models or images.
- **14 bodies, 16 materials, 8 faces and 8 moods**, in any colour, with your text on them.
- **Alive.** They blink, look at the pointer, work, celebrate and shake their heads.
- **Light on the page.** Every character shares one renderer, and a character that is not moving costs nothing.

**[Read the docs](https://docs.onekind.tech/docs/bloop)**, with a playground you can try in the browser.

## Install

```sh
pnpm add @onekind/bloop three
```

Needs [three.js](https://threejs.org) 0.180 to 0.188, which does the drawing. The React component needs React 18 or later.

## Quick start

```tsx
import { Character } from '@onekind/bloop';
import '@onekind/bloop/skins';

<Character type="computer" color="#438bff" skin="fuzzy" expression="happy" />;
```

The second import adds the materials. Without it there is `clay`, and less to download.

## Without React

One import adds an HTML element with the same options, for Vue, Svelte, Solid, Angular, Astro or no framework. It does not load React:

```ts
import '@onekind/bloop/element';
import '@onekind/bloop/skins';
```

```html
<bloop-character type="computer" color="#438bff" skin="fuzzy" expression="happy"></bloop-character>
```

`textColor` is written `text-color`. What you put inside the element is shown where WebGL is not available.

## Examples

A team, each in their own colour and material:

```tsx
const TEAM = [
  { type: 'clover', color: '#f5b32f', skin: 'fuzzy' },
  { type: 'half', color: '#9b6cf5', skin: 'jelly', eyes: 'owl' },
  { type: 'triangle', color: '#f0574c', skin: 'clay', eyes: 'block' },
  { type: 'square', color: '#a4d92b', skin: 'metal', eyes: 'visor' },
  { type: 'slant', color: '#f58fae', skin: 'leather', eyes: 'moon' },
] as const;

<ul>
  {TEAM.map((look) => (
    <li key={look.type}>
      <Character {...look} size={64} follow />
    </li>
  ))}
</ul>;
```

An assistant that shows what it is doing:

```tsx
function Assistant({ busy, failed }: { busy: boolean; failed: boolean }) {
  return (
    <Character
      type="computer"
      color="#3f86ee"
      expression={failed ? 'sad' : busy ? 'neutral' : 'happy'}
      motion={failed ? 'shake' : busy ? 'working' : 'idle'}
      label={failed ? 'Something went wrong' : busy ? 'Working' : 'Ready'}
    />
  );
}
```

Text in place of the face, in your colour and font. A printer prints it instead:

```tsx
<Character type="phone" color="#ec5f8d" text="3 new" />
<Character type="computer" color="#3f86ee" text="404" textColor="#ff5d5d" font="Georgia, serif" />
<Character type="printer" color="#e9d6b8" skin="wood" text="Invoice" motion="working" />
```

## More

- [Characters: bodies, eyes, expressions and colours](https://docs.onekind.tech/docs/bloop/characters)
- [Materials, and writing your own](https://docs.onekind.tech/docs/bloop/materials)
- [Motion](https://docs.onekind.tech/docs/bloop/motion)
- [Text](https://docs.onekind.tech/docs/bloop/text)
- [Without React](https://docs.onekind.tech/docs/bloop/element)
- [All props and their defaults](https://docs.onekind.tech/docs/bloop/props)
- [Performance](https://docs.onekind.tech/docs/bloop/performance)

## Licence

[MIT](https://github.com/onekind-tech/onekind-utils/blob/main/LICENSE)
