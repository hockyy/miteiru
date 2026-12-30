import {createContext, useContext} from 'react';
import {useAppControls} from '../../hooks/useAppControls';
import type {AppControl, AppScope} from '../../utils/appControls';
import type {CJKStyling} from '../../utils/CJKStyling';
import {SUBTITLE_FONT_OPTIONS, fontLabel} from '../../utils/fonts';
import {videoConstants} from '../../utils/constants';

// Both sidebars stay mounted while inert. Their child controls must disappear when closed.
export const SettingsVisible = createContext(false);
export const useSettingControls = (controls: AppScope) => {
  const visible = useContext(SettingsVisible);
  useAppControls(visible ? controls : null);
};

export const toggleSetting = (label: string, change: (value: boolean) => unknown, confirm?: AppControl['confirm']): AppControl => ({
  label, args: {value: {type: 'boolean'}}, confirm,
  run: ({value}) => change(value),
});

export const slider = (label: string, minimum: number, maximum: number, step: number, change: (value: number) => unknown): AppControl => ({
  label: step === 1 ? label : `${label} (step ${step})`,
  args: {value: {type: step >= 1 ? 'integer' : 'number', minimum, maximum}},
  run: ({value}) => {
    const steps = (value - minimum) / step;
    if (Math.abs(steps - Math.round(steps)) > 1e-7) throw new Error(`Use increments of ${step}.`);
    return change(value);
  },
});

type UpdateStyle = (path: string, value: unknown) => unknown;

/** Only supply controls the language and current settings make visible. */
export function readingControls(s: CJKStyling, lang: string, reading: string | undefined, update: UpdateStyle, paidNotice?: string): AppScope {
  const japanese = lang === videoConstants.japaneseLang;
  const chinese = lang === videoConstants.chineseLang;
  const toggle = (key: keyof CJKStyling, label: string) => toggleSetting(label, value => update(key, value));
  return {
    scope: 'reading',
    state: {
      lang, ...(reading && {showFurigana: !!s.showFurigana}),
      ...(japanese && {showRomaji: !!s.showRomaji, showFuriganaOnKana: !!s.showFuriganaOnKana}),
      showMeaning: !!s.showMeaning, positionMeaningTop: !!s.positionMeaningTop,
      meaningLength: s.maximalMeaningLengthPerCharacter, learning: !!s.learning, showSpace: !!s.showSpace,
      removeHearingImpaired: !!s.removeHearingImpaired,
      ...(chinese && {
        forceSimplified: !!s.forceSimplified, toneColors: !!s.mandarinToneColors,
        toneTarget: s.mandarinToneTarget ?? 'both', tonePalette: s.mandarinTonePalette ?? 'default',
        hsk: !!s.mandarinHsk, hskAbove: s.mandarinHskAbove ?? 0,
      }),
    },
    actions: {
      showFurigana: !!reading && toggle('showFurigana', `Show ${reading}`),
      showFuriganaOnKana: japanese && s.showFurigana && toggle('showFuriganaOnKana', 'Show furigana on kana'),
      showRomaji: japanese && toggle('showRomaji', 'Show romaji'),
      showMeaning: toggle('showMeaning', 'Show word meanings'),
      positionMeaningTop: s.showMeaning && toggle('positionMeaningTop', 'Meanings above words'),
      meaningLength: s.showMeaning && slider('Letters per character', 0, 20, 1,
        value => update('maximalMeaningLengthPerCharacter', value)),
      learning: toggle('learning', 'Learning colours'),
      showSpace: toggle('showSpace', 'Space between words'),
      removeHearingImpaired: toggle('removeHearingImpaired', 'Hide hearing-impaired notes on next load'),
      forceSimplified: chinese && toggleSetting('Use simplified characters', value => update('forceSimplified', value), paidNotice),
      toneColors: chinese && toggle('mandarinToneColors', 'Tone colours'),
      toneTarget: chinese && s.mandarinToneColors && {
        label: 'Apply tone colours to', args: {value: {type: 'string', enum: ['hanzi', 'pinyin', 'both']}},
        run: ({value}) => update('mandarinToneTarget', value),
      },
      tonePalette: chinese && s.mandarinToneColors && {
        label: 'Tone colour palette', args: {value: {type: 'string', enum: ['default', 'accessible']}},
        run: ({value}) => update('mandarinTonePalette', value),
      },
      hsk: chinese && toggle('mandarinHsk', 'HSK underlines'),
      hskAbove: chinese && s.mandarinHsk && slider('Levels already known (7 includes 7–9)', 0, 7, 1,
        value => update('mandarinHskAbove', value === 7 ? 9 : value)),
    },
  };
}

/** Callers choose a colour by name. Paths and CSS strings never come from tool input. */
export function lookControls(s: CJKStyling, withMeaning: boolean, update: UpdateStyle): AppScope {
  const colors = new Map([
    ['text', 'text.color'], ['hover', 'text.hoverColor'], ['outline', 'stroke.color'],
    ['outlineHover', 'stroke.hoverColor'], ['background', 'background'],
  ]);
  if (withMeaning) {
    colors.set('meaning', 'textMeaning.color');
    colors.set('meaningHover', 'textMeaning.hoverColor');
  }
  return {
    scope: 'look',
    state: {
      font: fontLabel(s.text.fontFamily, SUBTITLE_FONT_OPTIONS), size: parseInt(s.text.fontSize), weight: s.text.weight,
      text: s.text.color, hover: s.text.hoverColor, outline: s.stroke.color, outlineHover: s.stroke.hoverColor,
      outlineWidth: parseFloat(s.stroke.width), background: s.background, fromTop: s.positionFromTop,
      position: parseInt(s.position), ...(withMeaning && {
        meaning: s.textMeaning.color, meaningHover: s.textMeaning.hoverColor, meaningWeight: s.textMeaning.weight,
      }),
    },
    actions: {
      font: {
        label: 'Choose a built-in font',
        args: {value: {type: 'string', enum: SUBTITLE_FONT_OPTIONS.filter(o => !o.requires).map(o => o.label)}},
        run: ({value}) => {
          const font = SUBTITLE_FONT_OPTIONS.find(o => !o.requires && o.label === value);
          if (!font) throw new Error('Choose a built-in font.');
          return update('text.fontFamily', font.value);
        },
      },
      size: slider('Text size in pixels', 10, 100, 1, value => update('text.fontSize', `${value}px`)),
      weight: slider('Text weight', 100, 800, 100, value => update('text.weight', value)),
      meaningWeight: withMeaning && slider('Meaning weight', 100, 800, 100, value => update('textMeaning.weight', value)),
      color: {
        label: 'Colour in #RRGGBB or #RRGGBBAA form',
        args: {target: {type: 'string', enum: [...colors.keys()]}, value: {type: 'string', maxLength: 9}},
        run: ({target, value}) => {
          const path = colors.get(target);
          if (!path || !/^#[\da-f]{6}([\da-f]{2})?$/i.test(value)) throw new Error('Choose a colour and a valid hex value.');
          return update(path, value);
        },
      },
      outlineWidth: slider('Outline width in pixels', 0, 1.5, 0.02, value => update('stroke.width', `${value}px`)),
      fromTop: toggleSetting('Position from the top', value => update('positionFromTop', value)),
      position: slider('Distance from edge as percent of height', 0, 100, 1, value => update('position', `${value}vh`)),
    },
  };
}
