import React from "react";
import {BookOpen, Download, FileUp, RefreshCw} from "lucide-react";
import type {LanguagePacksState} from "../../hooks/useLanguagePacks";
import {formatProgressSize, packActionLabel, packSize, type LanguagePack} from "../../utils/languagePacks";
import {HOME_ICON_BADGE} from "../UI/miteiruUiTheme";
import {Button} from "../Utils/Button";

export const ENGLISH_PACK_ID = "notes-en";

interface EnglishPackOfferProps {
  packs: LanguagePacksState;
  /** The word is being looked up again, as right after an install. */
  opening: boolean;
  onRetry: () => void;
  /** A button here was used and is about to be replaced by what it started. */
  onAct: () => void;
}

/**
 * Stands in for the definition until the optional English pack is installed. Only the learner's own
 * press starts a download. It runs in Rust, so closing the card leaves it running, and the next card
 * shows how far it got.
 */
export function EnglishPackOffer(props: EnglishPackOfferProps) {
  const {status, active} = props.packs;
  const pack = status?.packs.find(({id}) => id === ENGLISH_PACK_ID);
  const install = active?.packId === ENGLISH_PACK_ID ? active : null;
  const phase = install ? install.progress?.phase === "verify" ? "Checking" : install.installing ? "Installing" : "Downloading"
    : pack && pack.state !== "missing" && props.opening ? "Opening" : "";
  const doing = phase && phase + " the English dictionary";
  return <>
    {/* Always mounted, so a screen reader hears each step, and not every percent. */}
    <p role="status" className="sr-only">{doing}</p>
    <Offer {...props} pack={pack} install={install} doing={doing}/>
  </>;
}

function Offer({packs, pack, install, doing, onRetry, onAct}: EnglishPackOfferProps & {
  pack?: LanguagePack; install: LanguagePacksState["active"]; doing: string;
}) {
  const {status, active, error, busy} = packs;
  const act = (action: () => unknown) => () => {
    onAct();
    void action();
  };

  if (install) {
    const percent = Math.round(install.fraction * 100);
    return <div className="space-y-2.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3">
        <p aria-hidden="true" className="font-bold">{doing}…</p>
        <span className="text-sm tabular-nums text-blue-800">
          {!install.installing && install.totalBytes > 0 ? formatProgressSize(install.doneBytes, install.totalBytes) : percent + "%"}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <div role="progressbar" aria-label={doing} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent}
          className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-blue-100">
          <div className="h-full rounded-full bg-blue-700 transition-[width]" style={{width: percent + "%"}}/>
        </div>
        {install.cancelable && <Button type="secondary" size="small" onPress={act(packs.cancel)}>Cancel</Button>}
      </div>
      <p className="text-sm text-blue-800">You can keep watching. This carries on if you close the card.</p>
    </div>;
  }

  if (!status) return <div className="flex flex-wrap items-center gap-3 transition-opacity delay-300 starting:opacity-0">
    <p>Checking for the English dictionary…</p>
    <Button type="secondary" size="small" onPress={packs.refresh}>Check again</Button>
  </div>;

  if (!pack) return <p>This build of Miteiru doesn’t offer the English dictionary. You can still keep your own notes.</p>;

  if (pack.state !== "missing") return doing ? <p aria-hidden="true">{doing}…</p> : <div className="space-y-2">
    <p role="alert">The English dictionary is installed, but it didn’t open.</p>
    <Button size="small" onPress={act(onRetry)}>Try again</Button>
  </div>;

  return <div className="flex gap-3.5">
    <span aria-hidden="true" className={HOME_ICON_BADGE + " shrink-0 text-blue-900"}><BookOpen size={20}/></span>
    <div className="min-w-0 space-y-2.5">
      <div className="space-y-1">
        <h3 className="text-base font-bold leading-snug">Add the English dictionary</h3>
        {error ? <p role="alert" className="text-sm font-medium text-red-800">{error.message}</p>
          : <p className="text-sm text-blue-800">
            Meanings, examples, usage notes and word families for English subtitles. It works offline, and you can remove it in Home → Downloads.
          </p>}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Button disabled={busy} onPress={act(() => packs.installPack(ENGLISH_PACK_ID))}>
          {error ? <><RefreshCw size={15} aria-hidden="true"/>Try again</>
            : <><Download size={15} aria-hidden="true"/>{packActionLabel(pack)} · {packSize(pack.bytes)}</>}
        </Button>
        {error && <Button type="secondary" disabled={busy} onPress={act(packs.installFromFile)}>
          <FileUp size={15} aria-hidden="true"/>Install from a file…
        </Button>}
      </div>
      {active && <p role="status" className="text-sm text-blue-800">Another pack is downloading. This one can start when it’s done.</p>}
    </div>
  </div>;
}
