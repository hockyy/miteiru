import React, {useId} from "react";
import type {SubtitleTarget} from "../../utils/mediaUtils";

interface AssStyleChoiceProps {
  originalAss?: boolean;
  onChange: (originalAss: boolean) => void;
  slot?: SubtitleTarget;
  label?: string;
}

export const AssStyleChoice = ({originalAss = false, onChange, slot, label = "Subtitle style"}: AssStyleChoiceProps) => {
  const group = useId();
  const hint = slot === "primary" ? "Words stay clickable."
    : slot === "secondary" ? "Click English words for definitions and notes."
    : "Main subtitles and English translations stay clickable.";
  return (
    <fieldset className="min-w-0" aria-describedby={group}>
      <legend className="mb-1 text-sm font-medium text-white">{label}</legend>
      <div className="flex gap-1 rounded-xl bg-black/30 p-1">
        {[false, true].map(original => (
          <label key={String(original)} className="flex-1 cursor-pointer">
            <input className="peer sr-only" type="radio" name={group} checked={original === originalAss}
                   onChange={() => onChange(original)}/>
            <span className="block rounded-lg px-2 py-1.5 text-center text-sm font-bold text-white/70 hover:bg-white/10 peer-checked:bg-white peer-checked:text-slate-900 peer-focus-visible:ring-2 peer-focus-visible:ring-blue-400">
              {original ? "Original ASS" : "Miteiru"}
            </span>
          </label>
        ))}
      </div>
      <p id={group} className="mt-1 text-xs text-gray-300">
        {originalAss ? "Keep the file’s text, fonts, colors and positioning." : "Remove ASS formatting and use your subtitle settings."} {hint}
      </p>
    </fieldset>
  );
};
