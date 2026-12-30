import React, {useMemo, useState, useSyncExternalStore} from "react";
import {useAppControls} from "../../hooks/useAppControls";
import {buildShortcutGroups} from "../../utils/shortcuts";
import {keyCommandDefinitions} from "../../utils/keyCommands";
import {isMacPlatform} from "../../utils/platform";

// The platform is fixed for this window. Hydration must first reuse the exported Ctrl labels,
// then React reads the browser snapshot and switches macOS to Command labels.
const subscribePlatform = () => () => undefined;
const serverIsMac = () => false;

export const Key = ({
                      value,
                      extraClass = ""
                    }) => {
  return <div
      className={"unselectable whitespace-nowrap rounded-lg border border-blue-950 bg-white px-2.5 py-1.5 font-mono text-xs font-black text-blue-950 " + extraClass}
      style={{
        boxShadow: "2px 2px 0px 0px #93c5fd"
      }}>
    {value}
  </div>
}

/** Home's shortcut sheet: the same generated list as the video page's, for reading before you start. */
export const KeyboardHelp = ({languageName}: { languageName?: string }) => {
  const mac = useSyncExternalStore(subscribePlatform, isMacPlatform, serverIsMac);
  const shortcutGroups = useMemo(
    () => buildShortcutGroups(keyCommandDefinitions(languageName || 'main'), {languageName, mac}),
    [languageName, mac]
  );
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [pinned, setPinned] = useState<boolean | null>(null);
  const open = pinned ?? (hovered || focused);
  useAppControls({
    scope: 'shortcuts',
    state: open ? {open, groups: shortcutGroups} : {open},
    actions: {
      open: !open && {label: 'Show keyboard shortcuts', run: () => setPinned(true)},
      close: open && {label: 'Hide keyboard shortcuts', run: () => setPinned(false)},
    },
  });
  return (
    <div className="fixed bottom-4 right-4 z-50"
         onMouseEnter={() => { setHovered(true); setPinned(null); }}
         onMouseLeave={() => { setHovered(false); setPinned(null); }}
         onFocus={() => { setFocused(true); setPinned(null); }}
         onBlur={() => { setFocused(false); setPinned(null); }}>
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setPinned(pinned !== true)}
        className="rounded-full border-2 border-blue-300 bg-white px-4 py-2 text-sm font-black text-blue-900 shadow-lg transition-all hover:-translate-y-0.5 hover:bg-blue-50 focus:outline-none focus:ring-2 focus:ring-blue-400 focus:ring-offset-2"
      >
        ⌨️ Shortcuts
      </button>
      <section aria-hidden={!open} className={`absolute bottom-12 right-0 w-[min(92vw,720px)] rounded-3xl border-2 border-blue-200 bg-white/95 p-4 text-slate-900 shadow-2xl transition-all ${open ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-2 opacity-0'}`}>
        <div className="mb-3 flex flex-col gap-1 md:flex-row md:items-end md:justify-between">
          <div>
            <h2 className="text-lg font-bold text-blue-950">Keyboard Shortcuts</h2>
            <p className="text-xs text-slate-600">These work while a video is open. Press ? there to see them again.</p>
          </div>
          <div className="rounded-full bg-blue-50 px-3 py-1 text-xs font-semibold text-blue-800">
            {shortcutGroups.reduce((total, group) => total + group.items.length, 0)} shortcuts
          </div>
        </div>
        <div className="max-h-[70vh] overflow-y-auto pr-1">
          <div className="grid gap-3 md:grid-cols-2">
            {shortcutGroups.map((group) => (
              <div key={group.title} className="rounded-2xl border border-blue-100 bg-blue-50/60 p-3">
                <h3 className="mb-2 text-sm font-black text-blue-800">{group.title}</h3>
                <div className="space-y-2">
                  {group.items.map((item) => (
                    <div key={`${group.title}-${item.description}`} className="flex items-center gap-3 rounded-xl bg-white/70 px-3 py-2">
                      <Key value={item.keys}/>
                      <span className="min-w-0 text-xs font-semibold text-slate-700">{item.description}</span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>
    </div>
  );
}
