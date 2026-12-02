// Dev-only: turns the app's Android vector drawables into the site's SVGs (no packages).
//   node tools/convert-art.mjs [path to the app repo]
// Writes:
//   assets/art/avatar-<name>.svg  the Tea house avatars, moving like the app (AvatarMotion.kt)
//   assets/icons.svg              a sprite of the app's ic_* icons (<symbol id="i-<name>">, currentColor)
// The motion scripts below are copied by hand from AvatarMotion.kt (IDs 37-42): when the app
// changes one, change it here and run this again.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const site = resolve(fileURLToPath(new URL('..', import.meta.url)));
const app = resolve(process.argv[2] || 'D:/Android/Projects/SudokuOffline');
const drawable = join(app, 'app/src/main/res/drawable');

// ---------- A tiny XML reader (enough for vector drawables) ----------
function parseXml(src) {
  src = src.replace(/<!--[\s\S]*?-->/g, '').replace(/<\?xml[\s\S]*?\?>/, '');
  const root = { tag: '#root', attrs: {}, children: [] };
  const stack = [root];
  const re = /<(\/?)([\w:-]+)((?:\s+[\w:-]+="[^"]*")*)\s*(\/?)>/g;
  let m;
  while ((m = re.exec(src))) {
    const [, close, tag, rawAttrs, selfClose] = m;
    if (close) { stack.pop(); continue; }
    const attrs = {};
    for (const a of rawAttrs.matchAll(/([\w:-]+)="([^"]*)"/g)) attrs[a[1].replace(/^android:/, '')] = a[2];
    const node = { tag, attrs, children: [] };
    stack.at(-1).children.push(node);
    if (!selfClose) stack.push(node);
  }
  return root.children[0];
}

const num = (v, d) => (v === undefined ? d : parseFloat(v));
const fmt = n => +n.toFixed(4);

// "#RGB", "#RRGGBB", "#AARRGGBB" -> [css color, alpha]
function color(v, tinted) {
  if (!v) return null;
  if (tinted || v.startsWith('@') || v.startsWith('?')) return ['currentColor', 1];
  let h = v.slice(1);
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  if (h.length === 8) return ['#' + h.slice(2), parseInt(h.slice(0, 2), 16) / 255];
  return ['#' + h, 1];
}

// ---------- Vector drawable -> SVG markup ----------
function convert(xmlFile, { prefix, tinted = false, motion = null }) {
  const vector = parseXml(readFileSync(xmlFile, 'utf8'));
  const defs = [];
  let clipN = 0;
  const groupTracks = name => (motion ? motion.tracks.filter(t => t.target === name) : []);
  const keyframes = [];
  let animN = 0;

  // One animated wrapper per moving part, so each part keeps its own key times and easing.
  function animated(name, part, wrapInner, staticValue) {
    const tracks = groupTracks(name).filter(t => t.part === part);
    if (!tracks.length) return null;
    const t = tracks[0];
    const id = `${prefix}-k${animN++}`;
    const css = (v) => {
      switch (part) {
        case 'rotation': return `transform:rotate(${fmt(v)}deg)`;
        case 'translateX': return `transform:translateX(${fmt(v)}px)`;
        case 'translateY': return `transform:translateY(${fmt(v)}px)`;
        case 'scaleX': return `transform:scaleX(${fmt(v)})`;
        case 'scaleY': return `transform:scaleY(${fmt(v)})`;
        case 'alpha': return `opacity:${fmt(v)}`;
        case 'trimEnd': return `stroke-dashoffset:${fmt(1 - v)}`;
      }
    };
    keyframes.push(`@keyframes ${id}{${t.frames.map(([p, v]) => `${p}%{${css(v)}}`).join('')}}`);
    const dur = motion.cycle / t.repeats;
    return `animation:${id} ${dur}ms ${t.easing} infinite`;
  }

  function pathEl(node) {
    const a = node.attrs;
    const fill = color(a.fillColor, tinted);
    const stroke = color(a.strokeColor, tinted);
    const out = [`d="${a.pathData}"`];
    out.push(`fill="${fill ? fill[0] : 'none'}"`);
    const fa = (fill ? fill[1] : 1) * num(a.fillAlpha, 1);
    if (fill && fa < 1) out.push(`fill-opacity="${fmt(fa)}"`);
    if (a.fillType === 'evenOdd') out.push('fill-rule="evenodd"');
    if (stroke && num(a.strokeWidth, 0) > 0) {
      out.push(`stroke="${stroke[0]}"`, `stroke-width="${a.strokeWidth}"`);
      const sa = stroke[1] * num(a.strokeAlpha, 1);
      if (sa < 1) out.push(`stroke-opacity="${fmt(sa)}"`);
      if (a.strokeLineCap) out.push(`stroke-linecap="${a.strokeLineCap}"`);
      if (a.strokeLineJoin) out.push(`stroke-linejoin="${a.strokeLineJoin}"`);
      if (a.strokeMiterLimit) out.push(`stroke-miterlimit="${a.strokeMiterLimit}"`);
    }
    const styles = [];
    if (a.name) {
      const alpha = animated(a.name, 'alpha');
      const trim = animated(a.name, 'trimEnd');
      if (trim) { out.push('pathLength="1"', 'stroke-dasharray="1 1"'); }
      const anims = [alpha, trim].filter(Boolean).map(s => s.replace(/^animation:/, ''));
      if (anims.length) styles.push(`animation:${anims.join(',')}`);
    }
    if (styles.length) out.push(`style="${styles.join(';')}"`);
    if (node.children.some(c => c.tag === 'aapt:attr')) throw new Error(`${xmlFile}: gradients are not supported`);
    return `<path ${out.join(' ')}/>`;
  }

  function groupEl(node) {
    const a = node.attrs;
    const px = num(a.pivotX, 0), py = num(a.pivotY, 0);
    const name = a.name;
    const clips = node.children.filter(c => c.tag === 'clip-path');
    let inner = node.children.filter(c => c.tag !== 'clip-path').map(el).join('');
    let clipAttr = '';
    if (clips.length) {
      const id = `${prefix}-c${clipN++}`;
      defs.push(`<clipPath id="${id}">${clips.map(c => `<path d="${c.attrs.pathData}"/>`).join('')}</clipPath>`);
      clipAttr = ` clip-path="url(#${id})"`;
    }
    // Android: translate(t + pivot) . rotate . scale . translate(-pivot); a track replaces its static value.
    const parts = [
      ['translateX', num(a.translateX, 0), v => `translate(${fmt(v)} 0)`],
      ['translateY', num(a.translateY, 0), v => `translate(0 ${fmt(v)})`],
      ['rotation', num(a.rotation, 0), v => `rotate(${fmt(v)})`],
      ['scaleX', num(a.scaleX, 1), v => `scale(${fmt(v)} 1)`],
      ['scaleY', num(a.scaleY, 1), v => `scale(1 ${fmt(v)})`]
    ];
    let body = `<g${px || py ? ` transform="translate(${fmt(-px)} ${fmt(-py)})"` : ''}${clipAttr}>${inner}</g>`;
    for (const [part, value, fn] of parts.reverse()) {
      const anim = name ? animated(name, part) : null;
      if (anim) body = `<g style="${anim}">${body}</g>`;
      else if (value !== (part.startsWith('scale') ? 1 : 0)) body = `<g transform="${fn(value)}">${body}</g>`;
    }
    if (px || py) body = `<g transform="translate(${fmt(px)} ${fmt(py)})">${body}</g>`;
    return body;
  }

  function el(node) {
    if (node.tag === 'path') return pathEl(node);
    if (node.tag === 'group') return groupEl(node);
    return '';
  }

  const body = vector.children.map(el).join('');
  const vb = `0 0 ${vector.attrs.viewportWidth} ${vector.attrs.viewportHeight}`;
  return { body, defs: defs.join(''), keyframes: keyframes.join(''), viewBox: vb };
}

// ---------- The Tea house motion scripts (AvatarMotion.kt, IDs 37-42) ----------
const GESTURE = 'cubic-bezier(.42,0,.58,1)';
const ARRIVE = 'cubic-bezier(.05,.7,.1,1)';
const LOOP = 4000, LOOP_SHORT = 3000;
const TWINKLE_SCALE = 0.6, TWINKLE_ALPHA = 0.35;
const PART = { ROTATION: 'rotation', TRANSLATE_X: 'translateX', TRANSLATE_Y: 'translateY', SCALE_X: 'scaleX', SCALE_Y: 'scaleY', ALPHA: 'alpha', TRIM_END: 'trimEnd' };

function script(cycle, build) {
  const tracks = [];
  const t = (target, part, frames, { repeats = 1, easing = GESTURE } = {}) => tracks.push({ target, part: PART[part], frames, repeats, easing });
  const glow = target => t(target, 'ALPHA', [[0, 0.6], [50, 0.6], [62, 1], [80, 1], [100, 0.6]]);
  const twinkle = (n, from, peak, to) => {
    for (const p of ['SCALE_X', 'SCALE_Y']) t(`sparkle_${n}`, p, [[0, TWINKLE_SCALE], [from, TWINKLE_SCALE], [peak, 1], [to, TWINKLE_SCALE], [100, TWINKLE_SCALE]]);
    t(`fade_sparkle_${n}`, 'ALPHA', [[0, TWINKLE_ALPHA], [from, TWINKLE_ALPHA], [peak, 1], [to, TWINKLE_ALPHA], [100, TWINKLE_ALPHA]]);
  };
  const rise = (group, path, by) => {
    t(group, 'TRANSLATE_Y', [[0, 0], [56, 0], [92, by], [100, by]]);
    t(path, 'ALPHA', [[0, 0], [56, 0], [66, 1], [92, 0], [100, 0]]);
  };
  build({ t, glow, twinkle, rise, ARRIVE });
  return { cycle, tracks };
}

const avatars = {
  // 37 Capybara: a slow dip below the waterline, the yuzu bobs and tips, the steam rises, the lantern brightens.
  capybara: script(LOOP, ({ t, glow, twinkle }) => {
    t('capybara', 'TRANSLATE_Y', [[0, 0], [30, 0], [44, 1.8], [58, 1.8], [74, 0], [100, 0]]);
    t('yuzu', 'ROTATION', [[0, 0], [40, 0], [50, -14], [60, 8], [70, -3], [80, 0], [100, 0]]);
    t('yuzu', 'TRANSLATE_Y', [[0, 0], [40, 0], [50, -1.2], [62, 0], [100, 0]]);
    t('steam', 'TRANSLATE_Y', [[0, 0], [44, 0], [86, -3], [88, 0], [100, 0]]);
    t('fade_steam', 'ALPHA', [[0, 0.55], [44, 0.55], [60, 1], [86, 0], [92, 0], [100, 0.55]]);
    glow('fade_glow');
    t('shine', 'TRANSLATE_X', [[0, 0], [52, 0], [80, 52], [100, 52]]);
    twinkle(1, 48, 62, 82);
  }),
  // 38 Mountain goat: the head sweeps back, then paints its stroke left to right; a shine runs along the wet ink.
  'mountain-goat': script(LOOP, ({ t, twinkle }) => {
    t('head', 'ROTATION', [[0, 0], [18, 0], [32, -36], [36, -36], [62, 0], [100, 0]]);
    t('stroke', 'ALPHA', [[0, 1], [18, 1], [28, 0], [35, 0], [36, 1], [100, 1]]);
    t('stroke', 'TRIM_END', [[0, 1], [34, 1], [35, 0], [36, 0], [62, 1], [100, 1]]);
    t('shine', 'ROTATION', [[0, -36], [64, -36], [90, 0], [100, 0]]);
    t('fade_shine', 'ALPHA', [[0, 0], [64, 0], [68, 1], [86, 1], [92, 0], [100, 0]]);
    twinkle(1, 56, 70, 90);
  }),
  // 39 Hamster: one turn of the mill's handle, the cheeks puff, a green puff rises into two sparkles.
  hamster: script(LOOP_SHORT, ({ t, rise, twinkle }) => {
    t('handle', 'ROTATION', [[0, 0], [20, 0], [32, 22], [44, 0], [56, -16], [66, 0], [100, 0]]);
    t('handle', 'SCALE_X', [[0, 1], [20, 1], [32, 0.7], [44, 1], [56, 0.8], [66, 1], [100, 1]]);
    t('cheek', 'SCALE_X', [[0, 1], [50, 1], [60, 1.25], [76, 1], [100, 1]]);
    t('cheek', 'SCALE_Y', [[0, 1], [50, 1], [60, 1.25], [76, 1], [100, 1]]);
    rise('puff', 'fade_puff', -4);
    t('shine', 'TRANSLATE_X', [[0, 0], [40, 0], [70, 30], [100, 30]]);
    twinkle(1, 60, 72, 90);
    twinkle(2, 66, 78, 94);
  }),
  // 40 Mole: the lantern lifts and glows, the star sugar in the jar twinkles one after another.
  mole: script(LOOP, ({ t, twinkle }) => {
    t('lantern', 'TRANSLATE_Y', [[0, 0], [30, 0], [44, -2.2], [70, -2.2], [86, 0], [100, 0]]);
    t('lantern', 'ROTATION', [[0, 0], [30, 0], [44, -4], [70, -4], [86, 0], [100, 0]]);
    t('fade_glow', 'ALPHA', [[0, 0.6], [36, 0.6], [48, 1], [74, 1], [90, 0.6], [100, 0.6]]);
    for (let star = 1; star <= 3; star++) {
      const s = 46 + (star - 1) * 8;
      t(`fade_star_${star}`, 'ALPHA', [[0, 0.7], [s, 0.7], [s + 6, 0.2], [s + 12, 1], [s + 20, 0.7], [100, 0.7]]);
    }
    t('shine', 'TRANSLATE_X', [[0, 0], [56, 0], [82, 26], [100, 26]]);
    twinkle(1, 48, 62, 82);
    twinkle(2, 56, 70, 90);
  }),
  // 41 Shiba: a tail wag, the cloth's ends ripple, the bell swings once.
  shiba: script(LOOP_SHORT, ({ t, twinkle }) => {
    t('tail', 'ROTATION', [[0, 0], [18, 0], [26, -12], [34, 8], [42, -6], [50, 0], [100, 0]]);
    t('cloth', 'ROTATION', [[0, 0], [30, 0], [38, 6], [46, -4], [54, 0], [100, 0]]);
    t('cloth', 'SCALE_X', [[0, 1], [30, 1], [38, 1.08], [46, 0.96], [54, 1], [100, 1]]);
    t('bell', 'ROTATION', [[0, 0], [36, 0], [46, 18], [58, -12], [68, 5], [78, 0], [100, 0]]);
    t('shine', 'TRANSLATE_X', [[0, 0], [44, 0], [74, 52], [100, 52]]);
    twinkle(1, 40, 54, 74);
  }),
  // 42 Panda: the head tips into the note, three leaf-notes rise one after another and fade.
  panda: script(LOOP, ({ t, glow, twinkle }) => {
    t('head', 'ROTATION', [[0, 0], [30, 0], [42, 7], [70, 7], [84, 0], [100, 0]]);
    for (let note = 1; note <= 3; note++) {
      const s = 42 + (note - 1) * 8;
      t(`fade_note_${note}`, 'ALPHA', [[0, 0.35], [s, 0.35], [s + 6, 1], [s + 18, 1], [s + 30, 0.35], [100, 0.35]]);
    }
    glow('fade_glow');
    t('shine', 'TRANSLATE_X', [[0, 0], [46, 0], [76, 24], [100, 24]]);
    twinkle(1, 48, 62, 82);
  })
};

// Phase 0 is the still frame (the app's rest pose): reduced motion holds the loop there.
const STILL = '@media (prefers-reduced-motion: reduce){*{animation-play-state:paused!important;animation-delay:0s!important}}';

// The site shows five of the six (the Mole is left out to make five).
const SHOWN = ['capybara', 'shiba', 'panda', 'hamster', 'mountain-goat'];

for (const [name, motion] of Object.entries(avatars).filter(([name]) => SHOWN.includes(name))) {
  const file = join(drawable, `avatar_${name.replace('-', '_')}.xml`);
  const r = convert(file, { prefix: name.replace('-', ''), motion });
  const used = new Set(r.keyframes.match(/@keyframes [\w-]+/g) || []);
  const targets = new Set(motion.tracks.map(t => t.target));
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${r.viewBox}" width="192" height="192">` +
    `<style>g,path{transform-box:view-box;transform-origin:0 0}${r.keyframes}${STILL}</style>` +
    `<defs>${r.defs}</defs>${r.body}</svg>\n`;
  writeFileSync(join(site, `assets/art/avatar-${name}.svg`), svg);
  console.log(`avatar-${name}.svg  ${(svg.length / 1024).toFixed(1)} KB  ${used.size} moving parts (${targets.size} named)`);
}

// ---------- Icon sprite ----------
const icons = ['add', 'calendar', 'challenge', 'check', 'chevron_left', 'chevron_right', 'coin', 'erase', 'globe', 'heart', 'heart_empty',
  'hint', 'learn', 'lesson_claiming', 'lesson_coloring', 'lesson_full_notes', 'lesson_hidden_pair', 'lesson_naked_pair', 'lesson_pointing',
  'lesson_quads', 'lesson_swordfish', 'lesson_triples', 'lesson_x_wing', 'lesson_xy_wing', 'lesson_xyz_wing', 'lock', 'mail',
  'mode_classic', 'mode_diagonal', 'mode_killer', 'mode_samurai', 'notes', 'pause', 'person', 'play', 'ranks', 'settings', 'sudoku',
  'undo', 'wood', 'zoom_in', 'zoom_out'];
let symbols = '';
for (const name of icons) {
  // The coin and wood keep their own colors (gold is a reward); the rest take the text color.
  const own = name === 'coin' || name === 'wood';
  const r = convert(join(drawable, `ic_${name}.xml`), { prefix: `i${name}`, tinted: !own });
  symbols += `<symbol id="i-${name.replace(/_/g, '-')}" viewBox="${r.viewBox}">${r.defs ? `<defs>${r.defs}</defs>` : ''}${r.body}</symbol>`;
}
writeFileSync(join(site, 'assets/icons.svg'), `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">${symbols}</svg>\n`);
console.log(`icons.svg  ${icons.length} icons`);
