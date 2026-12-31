// The same characters for pages without React:
// <bloop-character type="computer" color="#438bff" skin="fuzzy"></bloop-character>
import { CHARACTER_TYPES } from './bodies.ts';
import { EXPRESSIONS, EYES } from './face.ts';
import { MOTIONS } from './motion.ts';
import { DEFAULTS, mount, type View } from './stage.ts';

export { CHARACTER_TYPES, type CharacterType } from './bodies.ts';
export { EXPRESSIONS, EYES, type Expression, type Eyes } from './face.ts';
export { MOTIONS, type Motion } from './motion.ts';
export { registerSkin, skinNames, type Skin, type SkinName } from './skin.ts';

/** One of a list, since an attribute can hold anything. */
const oneOf = <T extends string>(list: readonly T[], value: string | null) => list.find((item) => item === value);

// Nothing to extend where there is no page, such as on a server.
const Base = globalThis.HTMLElement ?? (class {} as typeof HTMLElement);

/**
 * Its attributes are the props of `Character`, with `text-color` for `textColor`. What is inside it is shown where
 * WebGL is not available.
 */
export class BloopCharacter extends Base {
  static observedAttributes = ['type', 'color', 'accent', 'skin', 'eyes', 'expression', 'motion', 'replay', 'text', 'text-color', 'font', 'follow', 'size', 'label'];
  #canvas: HTMLCanvasElement | undefined;
  #view: View | null = null;
  // A sheet and not a style on the canvas, so that a page can change the size with `::part(canvas)`.
  #sheet = new CSSStyleSheet();
  #size = 0;

  connectedCallback() {
    const root = this.shadowRoot ?? this.attachShadow({ mode: 'open' });
    root.adoptedStyleSheets = [this.#sheet];
    this.#canvas ??= Object.assign(document.createElement('canvas'), { part: 'canvas' });
    this.#view = mount(this.#canvas);
    root.replaceChildren(this.#view ? this.#canvas : document.createElement('slot'));
    this.#draw();
  }

  disconnectedCallback() {
    this.#view?.remove();
    this.#view = null;
  }

  attributeChangedCallback() {
    this.#draw();
  }

  #draw() {
    const canvas = this.#canvas;
    if (!this.#view || !canvas) return;
    const read = (name: string) => this.getAttribute(name);
    const size = Number(read('size')) || DEFAULTS.size;
    const label = read('label');
    if (size !== this.#size) this.#sheet.replaceSync(`:host { display: inline-block; line-height: 0 } canvas { display: block; width: ${size}px; height: ${size}px }`);
    this.#size = size;
    canvas.role = label ? 'img' : null;
    canvas.ariaLabel = label;
    canvas.ariaHidden = label ? null : 'true';
    this.#view.set({
      type: oneOf(CHARACTER_TYPES, read('type')) ?? 'circle',
      color: read('color') ?? DEFAULTS.color,
      accent: read('accent') ?? DEFAULTS.accent,
      skin: read('skin') ?? DEFAULTS.skin,
      eyes: oneOf(EYES, read('eyes')),
      expression: oneOf(EXPRESSIONS, read('expression')) ?? DEFAULTS.expression,
      motion: oneOf(MOTIONS, read('motion')) ?? DEFAULTS.motion,
      replay: read('replay') ?? undefined,
      text: read('text') ?? DEFAULTS.text,
      textColor: read('text-color') ?? undefined,
      font: read('font') ?? undefined,
      follow: this.hasAttribute('follow'),
      size,
    });
  }
}

declare global {
  interface HTMLElementTagNameMap {
    'bloop-character': BloopCharacter;
  }
}

if (globalThis.customElements && !customElements.get('bloop-character')) customElements.define('bloop-character', BloopCharacter);
