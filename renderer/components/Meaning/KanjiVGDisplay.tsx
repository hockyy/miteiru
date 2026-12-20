import React, {useEffect, useRef, useState} from 'react';
import {Button} from '../Utils/Button';

/** Stroke order is independent of the tree's meaning and sound colors. */
const KanjiVGDisplay = ({filename}: {filename: string}) => {
  const [file, setFile] = useState<{name: string; markup: string} | null>(null);
  const [replay, setReplay] = useState(0);
  const svgRef = useRef<HTMLDivElement>(null);
  const markup = file?.name === filename ? file.markup : '';

  useEffect(() => {
    if (!filename || !window.backend?.invoke) return;
    let active = true;
    window.backend.invoke('readKanjiSVG', filename).then((value: string) => {
      if (active) setFile(value?.includes('<svg') ? {name: filename, markup: value} : null);
    }).catch(() => {
      if (active) setFile(null);
    });
    return () => { active = false; };
  }, [filename]);

  useEffect(() => {
    const svg = svgRef.current?.querySelector('svg');
    if (!svg || !markup) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const paths = Array.from(svg.querySelectorAll('path[id^="kvg"]'));
    const numbers = svg.querySelectorAll('text');
    const animations: Animation[] = [];
    paths.forEach((path: SVGPathElement, index) => {
      path.style.stroke = '#1e4780';
      if (reduce || !path.animate || !path.getTotalLength) return;
      const length = path.getTotalLength();
      path.style.strokeDasharray = String(length) + ' ' + length;
      const timing = {duration: 630, delay: index * 650, fill: 'backwards' as const, easing: 'ease-in-out'};
      animations.push(path.animate([{strokeDashoffset: length}, {strokeDashoffset: 0}], timing));
      const label = numbers[index];
      if (label) animations.push(label.animate([{opacity: 0}, {opacity: 1}], timing));
    });
    return () => animations.forEach(animation => animation.cancel());
  }, [markup, replay]);

  if (!markup) return null;
  return (
    <div className="flex w-auto flex-col items-center gap-4 p-4">
      <Button type="primary" onPress={() => setReplay(count => count + 1)}>Repeat Animation</Button>
      <div className="svg-container [&>svg]:h-40 [&>svg]:w-40" ref={svgRef} dangerouslySetInnerHTML={{__html: markup}} />
    </div>
  );
};

export default KanjiVGDisplay;
