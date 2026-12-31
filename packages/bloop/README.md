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

## Props

| Prop | Default | |
|---|---|---|
| `type` | required | `circle` `square` `triangle` `quarter` `half` `slant` `plus` `clover` `computer` `phone` `walkie` `briefcase` `printer` `camera` |
| `color` | `#438bff` | Any CSS hex, rgb, hsl or named colour |
| `accent` | `#ffe3a3` | Second colour: lights, pupils, veins and chips |
| `skin` | `clay` | `clay`, and with `@onekind/bloop/skins` also `fuzzy` `velvet` `knit` `leather` `ribbed` `jelly` `metal` `chrome` `glow` `ceramic` `terrazzo` `marble` `stone` `wood` `holographic` |
| `expression` | `neutral` | `neutral` `happy` `sleepy` `sad` `angry` `surprised` `bored` `wink` |
| `eyes` | `pip` | `pip` `visor` `tall` `owl` `block` `moon` `mono` `odd` |
| `motion` | `idle` | `idle` blinks, `working` loops, `celebrate` and `shake` play once, `still` does nothing |
| `replay` | | Change it to play the motion again from its start |
| `text` | | Shown in place of the face. A printer prints it instead |
| `textColor` | | Any CSS colour. Light on a screen and dark elsewhere, unless set |
| `font` | | A CSS font family, such as `Inter, sans-serif` |
| `follow` | `false` | Look toward the pointer |
| `size` | `96` | Width and height in pixels |
| `label` | | Describes the character to screen readers. Without it, it is decorative |
| `fallback` | | Shown where WebGL is not available |

`className` and `style` go to the canvas, whose background is transparent.

## Good to know

- With Next.js, import the skins in a client component, so that they reach the browser.
- The first time a material is used, the graphics card needs a few tenths of a second to get it ready. The page keeps moving meanwhile.
- A skin that is not there, or whose GLSL does not compile, is drawn as `clay`, with a message in the console.
- `fuzzy` costs the most to draw, since its fur is many layers.
- Small characters are drawn with less detail, so a long list of them stays light.
- With reduced motion turned on, characters hold still and still change expression.
- `jelly` is glossy and lit from inside, but you cannot see through it.

## More

- [Characters: bodies, eyes, expressions and colours](https://docs.onekind.tech/docs/bloop/characters)
- [Materials, and writing your own](https://docs.onekind.tech/docs/bloop/materials)
- [Motion](https://docs.onekind.tech/docs/bloop/motion)
- [Text](https://docs.onekind.tech/docs/bloop/text)
- [Without React](https://docs.onekind.tech/docs/bloop/element)
- [All props](https://docs.onekind.tech/docs/bloop/props)
- [Performance](https://docs.onekind.tech/docs/bloop/performance)

## Licence

[MIT](https://github.com/onekind-tech/onekind-utils/blob/main/LICENSE)
