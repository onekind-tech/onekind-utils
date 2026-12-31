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

## Quick start

```tsx
import { Character } from '@onekind/bloop';
import '@onekind/bloop/skins';

<Character type="computer" color="#438bff" skin="fuzzy" expression="happy" />;
```

## Without React

The same characters as an HTML element, for Vue, Svelte, Solid, Angular, Astro or no framework:

```ts
import '@onekind/bloop/element';
import '@onekind/bloop/skins';
```

```html
<bloop-character type="computer" color="#438bff" skin="fuzzy" expression="happy"></bloop-character>
```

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

A cheer for every order. `celebrate` plays once, and a new `replay` plays it again:

```tsx
<Character type="briefcase" color="#ec6f1f" skin="leather" expression="happy" motion="celebrate" replay={orders.length} />
```

Text in place of the face, in your colour and font. A printer prints it instead:

```tsx
<Character type="phone" color="#ec5f8d" text="3 new" />
<Character type="computer" color="#3f86ee" text="404" textColor="#ff5d5d" font="Georgia, serif" />
<Character type="printer" color="#e9d6b8" skin="wood" text="Invoice" motion="working" />
```

A second colour for lights, pupils, veins and chips:

```tsx
<Character type="walkie" color="#17b392" accent="#4ff0f0" />
<Character type="circle" color="#dfe4ea" accent="#6fb2e8" skin="terrazzo" eyes="mono" />
<Character type="quarter" color="#3f6df0" accent="#d9b27c" skin="marble" eyes="tall" />
```

A material of your own, from a few numbers and a line of GLSL:

```ts
import { registerSkin } from '@onekind/bloop';

registerSkin('candy', {
  roughness: 0.2,
  clearcoat: 1,
  color: 'return mix(base, accent, step(0.0, sin((p.x + p.y) * 12.0)));',
});
```

```tsx
<Character type="half" color="#f0574c" accent="#fff4e6" skin="candy" />
```

The character someone chose, saved and drawn again. `CharacterConfig` is the props that say what a character is, all of them strings:

```tsx
import { Character, type CharacterConfig } from '@onekind/bloop';

const avatar: CharacterConfig = { type: 'clover', color: '#f5b32f', skin: 'knit', eyes: 'odd' };

<Character {...avatar} size={40} label="Ada" />;
```

A PNG of it, for an email or a link preview. The `ref` is the canvas:

```tsx
const canvas = useRef<HTMLCanvasElement>(null);

<Character ref={canvas} {...avatar} motion="still" size={256} />
<button onClick={() => canvas.current?.toBlob((picture) => picture && upload(picture))}>Save</button>
```

## More

- [Characters: bodies, eyes, expressions and colours](https://docs.onekind.tech/docs/bloop/characters)
- [Materials, and writing your own](https://docs.onekind.tech/docs/bloop/materials)
- [Motion](https://docs.onekind.tech/docs/bloop/motion)
- [Text](https://docs.onekind.tech/docs/bloop/text)
- [Without React](https://docs.onekind.tech/docs/bloop/element)
- [Saving a character, and a picture of it](https://docs.onekind.tech/docs/bloop/saving)
- [All props and their defaults](https://docs.onekind.tech/docs/bloop/props)
- [Performance](https://docs.onekind.tech/docs/bloop/performance)

## Licence

[MIT](https://github.com/onekind-tech/onekind-utils/blob/main/LICENSE)
