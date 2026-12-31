# Working on @onekind/bloop

A character is a shape, a face and a material, posed for a moment in time and drawn by one shared renderer.

| File | Responsibility |
|---|---|
| `src/index.ts` | The public names |
| `src/character.tsx` | The React component: a canvas, and its props handed to the stage |
| `src/element.ts` | The same as an HTML element, without React |
| **What it is**, no drawing | |
| `src/bodies.ts` | Each body as a distance function, with its parts, where its face goes and how it works |
| `src/mesher.ts` | A distance function to triangles, with the shading of its corners |
| `src/face.ts` | Eyes and mouths for each expression |
| `src/motion.ts` | The pose at a moment, and the way from one pose to another |
| **How it looks** | |
| `src/skin.ts` | The list of skins, and what each adds to the shader of three.js |
| `src/skins.ts` | Every skin but clay |
| **Drawing** | |
| `src/model.ts` | One character built to be drawn: body, parts, face, fur and text, and how to recolour it |
| `src/stage.ts` | The one renderer: moves each character, draws those that changed and copies them to their canvases |

Tests run without a browser. They check that every body is a closed surface, that motions end where they began, and that the lines of the three.js shader the skins hook into are still there:

```sh
pnpm --filter @onekind/bloop test
```

A material is shader code in a string, which only a browser can check. One more test draws every material on every body in Chrome, which has to be installed, and fails if a shader does not compile or a picture stays empty:

```sh
pnpm test:browser
```

Whether a character looks right is checked by eye. `pnpm demo:bloop` opens a page with every body, skin and expression.

The picture in the README is `/hero.html` of that page.
