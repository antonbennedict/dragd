import { h, ICON } from './dom';

const STEPS = [
  { icon: ICON.pedal, title: 'Burnout', text: 'Hold BRAKE and GAS together to spin the rear tyres. Let go when the tyre bar is in the green, then tap STAGE.' },
  { icon: ICON.flag, title: 'Stage', text: 'Feather GAS to creep forward until both small top bulbs on the tree light up. Then hold BRAKE.' },
  { icon: ICON.bolt, title: 'Launch', text: 'While the ambers count down, hold BRAKE and GAS to build boost. Let go of BRAKE when it turns green. Leaving early is a red light.' },
  { icon: ICON.chart, title: 'Shift', text: 'Tap the up arrow when the shift light fills up (the green mark on the tach). With a nitrous kit, hold NOS from 2nd gear.' },
];

/** Four short cards before the first race. Skippable; can be shown again from Settings. */
export function tutorialOverlay(onDone: () => void): HTMLElement {
  let i = 0;
  const card = h('div.sheet.carbon.tut', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'How to race' });
  const scrim = h('div.scrim', {}, card);
  const finish = () => {
    scrim.remove();
    onDone();
  };
  const render = () => {
    const s = STEPS[i]!;
    card.replaceChildren(
      h('div.sheethead', {}, h('div.label', {}, `How to race · ${i + 1} of ${STEPS.length}`), h('button.linkbtn', { onclick: finish }, 'Skip')),
      h('div.tutbody', {}, h('div.tuticon', { html: s.icon }), h('div', {}, h('h2', {}, s.title), h('p', {}, s.text))),
      h('div.tutfoot', {},
        h('div.dots', { 'aria-hidden': 'true' }, ...STEPS.map((_, k) => h(`i${k === i ? '.on' : ''}`))),
        h('div', { style: 'display:flex;gap:8px' },
          i > 0 ? h('button.btn', { onclick: () => { i--; render(); } }, 'Back') : null,
          h('button.btn.primary', { onclick: () => { if (i < STEPS.length - 1) { i++; render(); } else finish(); } }, i < STEPS.length - 1 ? 'Next' : "Let's race"))),
    );
    (card.querySelector('.btn.primary') as HTMLElement | null)?.focus();
  };
  render();
  return scrim;
}
