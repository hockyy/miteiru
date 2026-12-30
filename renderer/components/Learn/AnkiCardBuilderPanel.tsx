/** Right-column Anki card builder shell on /learn. Content: AnkiCardBuilderDisplay.tsx */
import React from 'react';
import {SentenceAnkiDraft} from '../../types/sentenceAnki';
import {MiteiruPanel, UI_ACTION_BTN} from '../UI';
import {AnkiCardBuilderDisplay} from './AnkiCardBuilderDisplay';
import {useAppControls} from '../../hooks/useAppControls';

interface AnkiCardBuilderPanelProps {
  visible?: boolean;
  draft: SentenceAnkiDraft | null;
  isBuilding: boolean;
  isOpening: boolean;
  openStatusMessage?: string | null;
  errorMessage?: string;
  onUpdateDraft: (updates: Partial<SentenceAnkiDraft>) => void;
  onOpen: () => void;
  onClose: () => void;
}

export const AnkiCardBuilderPanel: React.FC<AnkiCardBuilderPanelProps> = ({
  visible = true,
  draft,
  isBuilding,
  isOpening,
  openStatusMessage,
  errorMessage,
  onUpdateDraft,
  onOpen,
  onClose,
}) => {
  const isVisible = isBuilding || !!draft || !!errorMessage;
  const editable = visible && !!draft && !isBuilding && !isOpening;
  useAppControls(!isVisible ? null : {
    scope: 'card',
    dirty: draft || isBuilding ? 'an unfinished Anki card' : undefined,
    state: {visible, isBuilding, isOpening, ready: !!draft, failed: !!errorMessage, exported: !!openStatusMessage},
    actions: {
      edit: editable && {
        label: 'Edit a plain-text Anki card field.',
        args: {field: {type: 'string', enum: ['frontText', 'translation', 'note']}, text: {type: 'string', maxLength: 5000}},
        confirm: 'Replace a field in the current Anki draft?',
        run: ({field, text}) => onUpdateDraft({[field]: text}),
      },
      preview: editable && !!draft.frontText.trim() && {
        label: 'Show the Anki export preview. The learner decides whether to export.',
        run: () => { onOpen(); },
      },
      close: visible && !isBuilding && !isOpening && {
        label: 'Close the card builder.', confirm: draft ? 'Discard the Anki draft?' : undefined, run: onClose,
      },
    },
  });
  if (!isVisible) {
    return null;
  }

  return (
    <MiteiruPanel
      fill
      variant="emerald"
      label="Anki Card Builder"
      className="h-full"
      headerAction={
        <button type="button" onClick={onClose} className={UI_ACTION_BTN} title="Close">
          ✕
        </button>
      }
    >
      <AnkiCardBuilderDisplay
        draft={draft}
        isLoading={isBuilding}
        isOpening={isOpening}
        openStatusMessage={openStatusMessage}
        errorMessage={errorMessage}
        onUpdateDraft={onUpdateDraft}
        onOpen={onOpen}
      />
    </MiteiruPanel>
  );
};
