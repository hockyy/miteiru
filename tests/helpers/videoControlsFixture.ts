// Keep the controller registry and the real components in one hook-host bundle.
export {appControls} from '../../renderer/hooks/useAppControls';
export {Speed} from '../../renderer/components/VideoPlayer/Speed';
export {Volume} from '../../renderer/components/VideoPlayer/Volume';
export {default as MediaTrackSelectionModal} from '../../renderer/components/Utils/MediaTrackSelectionModal';
export {default as AudioTrackModal} from '../../renderer/components/Utils/AudioTrackModal';
export {UserDictionaryPanel} from '../../renderer/components/VideoPlayer/UserDictionaryPanel';
