import React, {type ReactNode, useEffect, useId, useState} from 'react';
import {useCaptionShareControls} from '../../hooks/useCaptionShareControls';
import {Mic, Radio, RefreshCw, Square} from 'lucide-react';
import {
  CAPTION_TARGETS, type CaptionShareStatus, type CaptionSharing, type CaptionTarget, useCaptionSharing,
} from '../../hooks/useCaptionSharing';
import type {LiveCaptionsApiState} from '../../types/liveCaptions';
import {Button} from '../Utils/Button';
import {CopyButton} from '../Utils/CopyButton';
import {ModalShell} from '../Utils/ModalShell';

type Props = {sharing: CaptionSharing};
const copyStyle = 'border-white/20 bg-white/10 font-bold text-white hover:bg-white/20';
const hint = 'text-xs leading-relaxed text-white/75';
const card = 'rounded-xl border border-white/15 bg-white/5 p-3 sm:p-4';
const people = (count: number) => `${count} ${count === 1 ? 'viewer' : 'viewers'}`;
const targetName = (target: string) => CAPTION_TARGETS[target as CaptionTarget] ?? target;

/** Whoever shares should know when that includes their own voice. */
function useMicCaptions() {
  const [mic, setMic] = useState(false);
  useEffect(() => {
    let current = true;
    const read = ({running, source}: LiveCaptionsApiState) => { if (current) setMic(running && source?.kind === 'mic'); };
    void window.miteiru.liveCaptions.getState().then(read, () => {});
    const stop = window.miteiru.liveCaptions.onState(read);
    return () => {
      current = false;
      stop();
    };
  }, []);
  return mic;
}

function Option({type, name, checked, disabled, onChange, title, children}: {
  type: 'radio' | 'checkbox'; name: string; checked: boolean; disabled?: boolean;
  onChange: (checked: boolean) => void; title: string; children: ReactNode;
}) {
  const id = useId();
  return (
    <div className={`rounded-xl border p-3 ${checked ? 'border-blue-300 bg-blue-400/15' : 'border-white/15 bg-white/5'}`}>
      <label className={`flex items-start gap-3 ${disabled ? 'opacity-60' : 'cursor-pointer'}`}>
        <input type={type} name={name} checked={checked} disabled={disabled} aria-describedby={id}
          onChange={event => onChange(event.currentTarget.checked)} className="mt-1 size-4 shrink-0 accent-blue-400"/>
        <span className="text-sm font-bold">{title}</span>
      </label>
      <div id={id} className={`mt-1 pl-7 ${hint}`}>{children}</div>
    </div>
  );
}

function Setup({sharing}: Props) {
  const {options, setOptions, addresses, refresh, canTranslate, busy, ready, start} = sharing;
  const [loading, setLoading] = useState(false);
  const name = useId();
  const {tailscaleIp, translationTarget, analysis} = options;
  const find = async () => {
    setLoading(true);
    await refresh();
    setLoading(false);
  };
  useEffect(() => { void refresh(); }, [refresh]);
  return (
    <div className="space-y-5">
      <p className="text-sm leading-relaxed text-white/85">
        Show live captions on your phone or in OBS. Viewers get the caption text, never audio. Each one needs a code from this window.
        Sharing is off until you start it here.
      </p>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-bold text-yellow-200">Who can connect</legend>
        <Option type="radio" name={name} checked={!tailscaleIp} onChange={() => setOptions({tailscaleIp: null})} title="Only this PC">
          For OBS and other apps on this computer.
        </Option>
        <Option type="radio" name={name} checked={!!tailscaleIp} disabled={!addresses.length}
          onChange={() => setOptions({tailscaleIp: addresses[0] ?? null})} title="This PC and my Tailscale devices">
          {addresses.length ? <>For a phone signed in to your Tailscale network. Windows may ask you to allow the connection.</>
            : 'Connect Tailscale on this PC to use a phone.'}
          <span className="mt-2 flex flex-wrap items-center gap-2">
            {addresses.length > 1 && tailscaleIp ? <select aria-label="Tailscale address" value={tailscaleIp}
              onChange={event => setOptions({tailscaleIp: event.currentTarget.value})}
              className="cursor-pointer rounded-lg border border-white/20 bg-slate-900 px-2 py-1.5 text-white focus-visible:outline-white">
              {addresses.map(address => <option key={address}>{address}</option>)}
            </select> : addresses.length > 0 && <code>{addresses[0]}</code>}
            <button type="button" disabled={loading} onClick={() => void find()}
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg bg-white/10 px-2 py-1 font-bold hover:bg-white/20 focus-visible:outline-white disabled:opacity-60">
              <RefreshCw size={13} aria-hidden="true" className={loading ? 'motion-safe:animate-spin' : ''}/> Check again
            </button>
          </span>
        </Option>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="mb-2 text-sm font-bold text-yellow-200">Extras, off unless you add them</legend>
        <Option type="checkbox" name={`${name}-words`} checked={analysis} onChange={checked => setOptions({analysis: checked})} title="Words and readings">
          Worked out on this PC, only while a viewer shows them.
        </Option>
        <Option type="checkbox" name={`${name}-translate`} checked={!!translationTarget} disabled={!canTranslate}
          onChange={checked => setOptions({translationTarget: checked ? 'en' : null})} title="Paid translation with OpenRouter">
          {canTranslate ? 'Sends each finished caption line to OpenRouter and charges your account, only while a viewer asks for the translation.'
            : 'Save an OpenRouter key and model in Settings → AI to use this.'}
          {translationTarget && <label className="mt-2 flex flex-wrap items-center gap-2 font-bold text-white">
            Translate into
            <select value={translationTarget} onChange={event => setOptions({translationTarget: event.currentTarget.value as CaptionTarget})}
              className="cursor-pointer rounded-lg border border-white/20 bg-slate-900 px-2 py-1.5 text-white focus-visible:outline-white">
              {Object.entries(CAPTION_TARGETS).map(([code, label]) => <option key={code} value={code}>{label}</option>)}
            </select>
          </label>}
        </Option>
      </fieldset>
      <Button className="w-full" disabled={!ready || !!busy} onPress={() => void start()}>
        <Radio size={16} aria-hidden="true"/> {busy === 'start' ? 'Starting…' : translationTarget ? 'Start sharing with paid translation' : 'Start sharing'}
      </Button>
    </div>
  );
}

function Address({label, url}: {label: string; url: string}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <code className="min-w-0 flex-1 basis-52 select-all rounded-lg bg-black/30 px-2.5 py-1.5 text-xs [overflow-wrap:anywhere]">{url}</code>
      <CopyButton label={label} text={url} className={copyStyle}/>
    </div>
  );
}

function PairingCode({sharing}: Props) {
  const {code, busy, pair} = sharing;
  return (
    <section aria-label="Pairing code" className={`${card} text-center`}>
      <div role="status">
        {code ? <>
          <p className="font-mono text-4xl font-black tabular-nums tracking-[0.2em] text-yellow-200" aria-label={[...code.value].join(' ')}>
            {code.value.slice(0, 3)} {code.value.slice(3)}
          </p>
          <p className={`mt-1 ${hint}`}>Type it on the viewer. Works once, until {new Date(code.expiresAtMs).toLocaleTimeString()}.</p>
        </> : <p className="text-sm text-white/85">Every viewer needs its own code, so only devices you choose can connect.</p>}
      </div>
      <Button className="mt-3" type={code ? 'secondary' : 'primary'} size="small" disabled={!!busy} onPress={() => void pair()}>
        {code ? 'New code' : 'Show a pairing code'}
      </Button>
    </section>
  );
}

function PhoneDiscovery({sharing}: Props) {
  const {status: {discovery, sessionId}, busy} = sharing;
  const advertising = discovery === 'visible' || discovery === 'starting';
  return (
    <div className="space-y-2 border-t border-white/15 pt-3">
      <h4 className="font-bold">Miteiru for iPhone</h4>
      <p className={hint}>Open Captions and enter the address above, or choose Find Nearby on the same Wi-Fi. Check the address before entering your code.</p>
      <p role="status" className={advertising ? 'text-sm font-bold text-emerald-200' : hint}>
        {discovery === 'visible' ? 'Discoverable nearby for up to two minutes.' :
          discovery === 'starting' ? 'Starting nearby discovery…' :
          discovery === 'unavailable' ? 'Nearby discovery unavailable. Enter the address above instead.' :
          'On a trusted network only. Nearby devices can see your Tailscale address and port for two minutes. Captions still require Tailscale and pairing.'}
      </p>
      <Button type="secondary" size="small" disabled={!!busy} onPress={() => void sharing.discovery(!advertising, sessionId)}>
        {advertising ? 'Stop discovery' : 'Make discoverable for 2 minutes'}
      </Button>
    </div>
  );
}

function Live({sharing}: Props) {
  const {status, busy, revoke, stop} = sharing;
  const {subscribers, phoneUrl, localUrl, obsUrl, translationTarget, analysis} = status;
  return (
    <div className="space-y-4">
      <div className={`${card} flex flex-wrap items-center gap-3 border-emerald-300/40 bg-emerald-400/10`}>
        <div role="status" className="min-w-0 flex-1 basis-56">
          <p className="flex items-center gap-2 font-bold text-emerald-200"><Radio size={17} aria-hidden="true"/> Sharing · {people(subscribers.transcript)}</p>
          <p className={hint}>{status.tailscaleIp ? `This PC and your Tailscale devices, at ${status.tailscaleIp}.` : 'Only this PC can connect.'}</p>
          {analysis && <p className={hint}>Words and readings: {people(subscribers.analysis)} using them.</p>}
          {translationTarget && <p className={hint}>
            {targetName(translationTarget)} translation: {people(subscribers.translations[translationTarget] ?? 0)} using it. OpenRouter charges your account.
          </p>}
        </div>
        <Button type="danger" size="small" onPress={() => void stop()}><Square size={11} fill="currentColor" aria-hidden="true"/> Stop sharing</Button>
      </div>
      <PairingCode sharing={sharing}/>
      {phoneUrl && <section aria-label="Phone" className={`${card} space-y-2`}>
        <h3 className="font-bold">On your phone</h3>
        <p className={hint}>Use this address in Miteiru or a browser, then type a pairing code.</p>
        <Address label="Copy phone address" url={phoneUrl}/>
        <PhoneDiscovery sharing={sharing}/>
      </section>}
      {localUrl && obsUrl && <section aria-label="OBS" className={`${card} space-y-2`}>
        <h3 className="font-bold">In OBS</h3>
        <p className={hint}>Do this off air. The setup page shows on screen until it’s paired.</p>
        <ol className="list-decimal space-y-3 pl-5 text-sm leading-relaxed marker:font-bold marker:text-yellow-200">
          <li className="space-y-1.5"><p>Add a Browser source with the setup address.</p><Address label="Copy setup address" url={localUrl}/></li>
          <li>Right-click that source, choose <strong>Interact</strong> and type a pairing code.</li>
          <li className="space-y-1.5"><p>Change its address to the captions-only one, then use it in your live scene.</p><Address label="Copy OBS address" url={obsUrl}/></li>
        </ol>
        <p className={hint}>The captions-only page is transparent, and blank whenever captions stop or disconnect.</p>
        <div className="flex flex-wrap items-center gap-2 border-t border-white/15 pt-3">
          <p className={`min-w-0 flex-1 basis-52 ${hint}`}>To place it without any audio, use this address first. Its sample text is visible, so keep it off air.</p>
          <CopyButton label="Copy sample address" text={`${obsUrl}?preview=1`} className={copyStyle}/>
        </div>
      </section>}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className={`min-w-0 flex-1 basis-56 ${hint}`}>Pairing ends when you stop sharing. The addresses usually stay the same, but check them next time.</p>
        <Button type="secondary" size="small" disabled={!!busy} title="Every viewer will need a new code" onPress={() => void revoke()}>Disconnect all viewers</Button>
      </div>
    </div>
  );
}

function ShareWindow({sharing}: Props) {
  const {status, error, setOpen} = sharing;
  const mic = useMicCaptions();
  return (
    <ModalShell title="Share captions" icon={<Radio size={20} className="text-yellow-200" aria-hidden="true"/>} onClose={() => setOpen(false)}>
      {/* The player and Study listen for plain keys. Keep them from acting on what's behind this window. */}
      <div className="space-y-4" onKeyDown={event => event.stopPropagation()}>
        {error && <p role="alert" className="rounded-xl bg-red-400/15 p-3 text-sm text-red-100 [overflow-wrap:anywhere]">{error}</p>}
        {!status.active && status.reason && <p role="status" className="rounded-xl bg-amber-400/15 p-3 text-sm text-amber-100">Sharing stopped. {status.reason}</p>}
        {mic && <p role="status" className="flex items-start gap-2 rounded-xl bg-amber-400/15 p-3 text-sm text-amber-100">
          <Mic size={17} className="mt-0.5 shrink-0" aria-hidden="true"/>
          {status.active ? 'Your microphone is being captioned, so viewers can see what you say.' : 'Your microphone is being captioned now. Viewers will see what you say.'}
        </p>}
        {status.active ? <Live sharing={sharing}/> : <Setup sharing={sharing}/>}
      </div>
    </ModalShell>
  );
}

export function ShareCaptionsButton({sharing, dark = false}: Props & {dark?: boolean}) {
  const {active, subscribers} = sharing.status;
  return (
    <button type="button" aria-haspopup="dialog" onClick={() => sharing.setOpen(true)}
      title={active ? `Sharing captions with ${people(subscribers.transcript)}` : 'Show live captions on a phone or in OBS'}
      className={dark
        ? 'flex w-full cursor-pointer items-center gap-2 rounded-lg bg-white/10 px-2.5 py-2 text-left font-bold hover:bg-white/20 focus-visible:outline-white'
        : 'inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-blue-200 bg-white px-2.5 py-1 text-xs font-bold text-blue-900 hover:bg-yellow-100 focus-visible:outline-blue-600'}>
      <Radio size={16} aria-hidden="true" className={active ? dark ? 'text-emerald-300' : 'text-green-700' : ''}/>
      {active ? `Sharing · ${subscribers.transcript}` : dark ? 'Share with a phone or OBS' : 'Share'}
      {active && <span className="sr-only">{subscribers.transcript === 1 ? 'viewer' : 'viewers'}</span>}
    </button>
  );
}

/** Mounted on every page, so a running share is always visible and can always be stopped, even with no captions. */
export function CaptionShareStatusBar({raised = false}: {raised?: boolean}) {
  const sharing = useCaptionSharing();
  useCaptionShareControls(sharing);
  const [dismissed, setDismissed] = useState<CaptionShareStatus | null>(null);
  if (!sharing) return null;
  const {status, open, error, busy, setOpen, stop} = sharing;
  const {active, reason, translationTarget, subscribers} = status;
  const translating = translationTarget && subscribers.translations[translationTarget] > 0;
  const bar = `fixed left-4 z-[60] flex max-w-[calc(100vw-2rem)] flex-wrap items-center gap-x-3 gap-y-1.5 rounded-2xl border bg-slate-950/95 px-3 py-2 text-xs text-white shadow-xl ${raised ? 'bottom-24' : 'bottom-4'}`;
  const small = 'cursor-pointer rounded-lg px-2.5 py-1 font-bold focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-white';
  return <>
    {open && <ShareWindow sharing={sharing}/>}
    {active ? (
      <div role="region" aria-label="Caption sharing" className={`${bar} border-emerald-300/40`}>
        <p role="status" className="flex items-center gap-2 font-bold">
          <Radio size={15} className="shrink-0 text-emerald-300 motion-safe:animate-pulse" aria-hidden="true"/>
          Sharing captions · {people(subscribers.transcript)}{translating && ` · Paid ${targetName(translationTarget)} translation`}
          {(status.discovery === 'visible' || status.discovery === 'starting') && ' · Nearby discovery on'}
        </p>
        {error && !open && <p role="alert" className="basis-full text-red-200">{error}</p>}
        {!open && <button type="button" className={`${small} bg-white/10 hover:bg-white/20`} onClick={() => setOpen(true)}>Manage</button>}
        <button type="button" className={`${small} bg-red-600 hover:bg-red-700`} onClick={() => void stop()}>{busy === 'stop' ? 'Stopping…' : 'Stop'}</button>
      </div>
    ) : reason && !open && dismissed !== status && (
      <div role="alert" className={`${bar} border-amber-300/40`}>
        <p className="font-bold text-amber-100">Caption sharing stopped. {reason}</p>
        <button type="button" className={`${small} bg-white/10 hover:bg-white/20`} onClick={() => setDismissed(status)}>OK</button>
      </div>
    )}
  </>;
}
