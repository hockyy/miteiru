import assert from "node:assert/strict";
import {test} from "node:test";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import SubtitleSelectionModal from "../renderer/components/Utils/SubtitleSelectionModal";
import type {TrackSelection} from "../renderer/components/Utils/MediaTrackSelectionModal";
import type {SubtitlePreprocessOptions} from "../renderer/types/subtitlePreprocess";
import {HookHost, loadHooks} from "./helpers/reactHookHost";

function descendants(node: React.ReactNode): React.ReactElement<any>[] {
  if (!React.isValidElement<any>(node)) return [];
  const {children} = node.props as {children?: React.ReactNode};
  return [node, ...React.Children.toArray(children).flatMap(descendants)];
}

test("only ASS and SSA files offer original styling, with Miteiru selected by default", t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const Modal = loadHooks<typeof import('../renderer/components/Utils/SubtitleSelectionModal')>(
    'renderer/components/Utils/SubtitleSelectionModal.tsx', host,
  ).default;
  let preprocessOptions: SubtitlePreprocessOptions = {titleCaseAllCaps: true};
  const props = (fileName: string): React.ComponentProps<typeof SubtitleSelectionModal> => ({
    isOpen: true, fileName, currentAppLanguage: "Japanese", onClose() {}, onSelectPrimary() {}, onSelectSecondary() {},
    preprocessOptions, onPreprocessOptionsChange: options => { preprocessOptions = options; }
  });
  const markup = (name: string) => renderToStaticMarkup(React.createElement(SubtitleSelectionModal, props(name)));
  assert.doesNotMatch(markup("show.ass.srt"), /Original ASS/);
  assert.match(markup("show.sSa"), /Original ASS/);
  const initial = markup("show.ASS");
  assert.match(initial, /checked=""[^>]*\/><span[^>]*>Miteiru/);
  assert.match(initial, /Fix all-caps subtitles/);
  const choice = () => descendants(host.render(() => Modal(props("show.ass"))) as React.ReactElement)
    .find(node => Object.hasOwn(node.props, "originalAss"))!;
  choice().props.onChange(true);
  const original = markup("show.ass");
  assert.match(original, /English translations stay clickable/);
  assert.match(original, /Click English words for definitions and notes/);
  assert.doesNotMatch(original, /Fix all-caps subtitles/);
  assert.equal(preprocessOptions.originalAss, true);
  choice().props.onChange(false);
  assert.equal(preprocessOptions.titleCaseAllCaps, true);
  assert.match(markup("show.ass"), /Fix all-caps subtitles/);
});

test("embedded ASS choices are independent and reset on track changes and close", t => {
  const host = new HookHost();
  t.after(() => host.dispose());
  const Modal = loadHooks("renderer/components/Utils/MediaTrackSelectionModal.tsx", host).default;
  let selection: TrackSelection;
  const props = {
    isOpen: true, onClose() {}, onConfirm(value: TrackSelection) { selection = value; },
    fileName: "show.mkv", currentAppLanguage: "Japanese", appLanguageCode: "ja",
    subtitleTracks: [
      {index: 3, language: "jpn", codec: "ass"},
      {index: 4, language: "eng", codec: "ssa"},
      {index: 5, language: "fra", codec: "subrip"}
    ]
  };
  const read = () => host.render(() => Modal(props));
  const choice = (slot: string) => descendants(read()).find(node => node.props.slot === slot)?.props;
  const hasCaps = () => descendants(read()).some(node => node.props.type === "checkbox");
  choice("primary").onChange(true);
  assert.equal(hasCaps(), true);
  choice("secondary").onChange(true);
  assert.equal(hasCaps(), false);
  choice("primary").onChange(false);
  assert.equal(hasCaps(), true);
  descendants(read().props.footer).find(node => node.props.type === "primary")!.props.onPress();
  assert.deepEqual(selection.originalAss, {primary: false, secondary: true});
  const secondaryTracks = descendants(read()).filter(node => node.props.name === "secondarySubtitle");
  choice("primary").onChange(true);
  secondaryTracks[0].props.onChange();
  assert.equal(hasCaps(), false);
  secondaryTracks[3].props.onChange();
  assert.equal(choice("secondary"), undefined);
  assert.equal(hasCaps(), true);
  secondaryTracks[2].props.onChange();
  assert.equal(choice("secondary").originalAss, false);
  props.isOpen = false;
  assert.equal(read(), null);
  props.isOpen = true;
  assert.ok(!choice("primary").originalAss);
});
