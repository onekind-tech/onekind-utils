// The picture at the top of the README. Open /hero.html and take a screenshot of the page.
import { Character, type CharacterProps } from '@onekind/bloop';
import '@onekind/bloop/skins';
import { createRoot } from 'react-dom/client';

const CAST: CharacterProps[] = [
  { type: 'computer', color: '#3f86ee', skin: 'fuzzy', expression: 'happy' },
  { type: 'clover', color: '#e052ae', skin: 'knit', eyes: 'odd' },
  { type: 'walkie', color: '#17b392', accent: '#4ff0f0', expression: 'wink' },
  { type: 'half', color: '#9b6cf5', skin: 'jelly', eyes: 'owl' },
  { type: 'briefcase', color: '#ec6f1f', skin: 'leather', expression: 'sleepy' },
  { type: 'circle', color: '#dfe4ea', accent: '#6fb2e8', skin: 'terrazzo', eyes: 'mono' },
  { type: 'square', color: '#a4d92b', skin: 'metal', eyes: 'visor' },
  { type: 'printer', color: '#e9d6b8', skin: 'wood', text: 'hello', expression: 'happy' },
  { type: 'triangle', color: '#f0574c', eyes: 'block', expression: 'surprised' },
  { type: 'camera', color: '#8a5cf0', skin: 'velvet', expression: 'happy' },
  { type: 'slant', color: '#f58fae', skin: 'ribbed', eyes: 'moon' },
  { type: 'phone', color: '#f5b32f', skin: 'glow', expression: 'happy' },
];

createRoot(document.getElementById('root')!).render(CAST.map((look, i) => <Character key={i} {...look} motion="still" size={200} />));
