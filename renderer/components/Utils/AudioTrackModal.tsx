import React, {useEffect, useState} from 'react';
import {Play, Volume2} from 'lucide-react';
import {Button} from './Button';
import {MediaTrack} from '../../types/media';
import {getLanguageEmoji, pickDefaultAudioTrack} from "../../utils/mediaUtils";
import {describeEmbeddedTrack} from "../../utils/subtitleLabels";
import {ModalShell} from "./ModalShell";
import {useAppControls} from "../../hooks/useAppControls";

/**
 * Desktop shell: libmpv plays every track as-is, so a file with several audio tracks only needs
 * a choice of track, not a conversion. The track in the language being learned is preselected when
 * the file has one, otherwise the file's default.
 */
const AudioTrackModal = ({isOpen, onClose, onSelect, fileName, audioTracks, appLanguageCode = '', mode = 'open', currentIndex}: {
  isOpen: boolean;
  onClose: () => void;
  onSelect: (audioTrackIndex: number) => void;
  fileName: string;
  audioTracks: MediaTrack[];
  appLanguageCode?: string;
  /** 'switch' is the picker reopened during playback: it preselects the playing track and can be cancelled. */
  mode?: 'open' | 'switch';
  currentIndex?: number;
}) => {
  const switching = mode === 'switch';
  const defaultIndex = () => (switching && currentIndex !== undefined
      ? currentIndex
      : pickDefaultAudioTrack(audioTracks, appLanguageCode));
  const [selected, setSelected] = useState<number>(defaultIndex);
  useEffect(() => setSelected(defaultIndex()),
      // eslint-disable-next-line react-hooks/exhaustive-deps
      [audioTracks, appLanguageCode, switching, currentIndex, isOpen]);

  useAppControls(isOpen ? {
    scope: 'audioTracks', modal: true,
    state: {mode, selected, currentIndex, tracks: audioTracks.map((track, index) => describeEmbeddedTrack(track, index).label)},
    actions: {
      close: {label: switching ? 'Cancel' : 'Keep the default audio', run: onClose},
      select: audioTracks.length > 0 && {label: 'Select an audio track by zero-based index',
        args: {index: {type: 'integer', minimum: 0, maximum: audioTracks.length - 1}}, run: ({index}) => setSelected(index)},
      apply: !!audioTracks[selected] && {label: 'Play the selected track', run: () => onSelect(selected)},
    },
  } : null);
  if (!isOpen) return null;
  return (
      <ModalShell
          title={switching ? "Switch audio track" : "Choose an audio track"}
          icon={<Volume2 className="w-5 h-5 text-blue-300"/>}
          onClose={onClose}
          maxWidthClassName="max-w-lg"
          minSizeClassName="min-h-0 min-w-[min(92vw,24rem)]"
          footer={(
              <div className="flex justify-end gap-2">
                {switching && <Button type="secondary" onPress={onClose}>Cancel</Button>}
                <Button type="primary" onPress={() => onSelect(selected)}>
                  <div className="flex items-center gap-2"><Play className="w-4 h-4"/>{switching ? "Switch to this track" : "Play this track"}</div>
                </Button>
              </div>
          )}
      >
        <div className="text-center mb-4">
          <div className="text-white font-medium break-words">{fileName}</div>
          <div className="text-gray-400 text-xs mt-1">{audioTracks.length} audio tracks</div>
        </div>
        <div className="space-y-2 max-h-64 overflow-y-auto">
          {audioTracks.map((track, index) => (
              <label key={track.index} className="flex items-center gap-3 p-2 rounded hover:bg-gray-700 cursor-pointer">
                <input type="radio" name="audioTrack" checked={selected === index} onChange={() => setSelected(index)}
                       className="w-4 h-4 text-blue-600 bg-gray-600 border-gray-500"/>
                <div className="flex items-center gap-2 flex-1 min-w-0">
                  {getLanguageEmoji(track.language)}
                  <span className="text-white text-sm truncate">{describeEmbeddedTrack(track, index).label}</span>
                </div>
              </label>
          ))}
        </div>
      </ModalShell>
  );
};

export default AudioTrackModal;
