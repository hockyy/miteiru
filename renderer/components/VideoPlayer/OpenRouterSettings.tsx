/**
 * The OpenRouter key and model the AI tools use (word notes, translations, sentence analysis), kept in
 * the store as 'openrouter.apiKey' and 'openrouter.model', and whether models think before answering
 * ('openrouter.thinking'). Video settings (AI tab) and the Study page's settings both show it and edit
 * the same values.
 */
import React, {useCallback, useEffect, useId, useState} from "react";
import {Button} from "../Utils/Button";
import {useStoreData} from "../../hooks/useStoreData";
import {MITEIRU_PRIVACY_URL} from "../../utils/constants";
import {SidebarSection, SidebarSettingRow, SIDEBAR_FIELD_INPUT} from "./SidebarShell";
import Toggle from "./Toggle";
import {useAppControls} from "../../hooks/useAppControls";
import {SettingsVisible, toggleSetting} from "./settingControls";
import {
  DEFAULT_OPENROUTER_MODEL,
  DEFAULT_OPENROUTER_THINKING,
  OPENROUTER_KEYS_URL,
  OPENROUTER_THINKING_KEY,
  type OpenRouterThinking,
} from "../../utils/openRouterConstants";

export const OpenRouterSettings = () => {
  const [apiKey, setApiKey] = useStoreData('openrouter.apiKey', '');
  const [savedModel, setModel, modelLoaded, modelUnreadable] = useStoreData('openrouter.model', '');
  // The AI tools use the default until a model is saved. Sharing paid translations needs a saved one, as the learner's choice.
  const model = savedModel || DEFAULT_OPENROUTER_MODEL;
  const [thinking, setThinking] = useStoreData<OpenRouterThinking>(OPENROUTER_THINKING_KEY, DEFAULT_OPENROUTER_THINKING);
  const [modelDraft, setModelDraft] = useState(model);
  const [requestedModel, setRequestedModel] = useState<string>();
  const [showApiKey, setShowApiKey] = useState(false);
  const modelId = useId();
  const keyId = useId();

  useEffect(() => {
    setModelDraft(model);
  }, [model]);

  // The model saves on Save, so a half-typed id is never used; the key saves as it's typed.
  const saveModel = useCallback(() => {
    setModel(modelDraft.trim());
  }, [modelDraft, setModel]);
  const modelChanged = modelDraft.trim() !== model;
  // The default can be saved as it is. It is no unsaved change, though, and nothing but Save stores it.
  const canSaveModel = !!modelDraft.trim() && (modelChanged || (modelLoaded && !modelUnreadable && !savedModel));
  const visible = React.useContext(SettingsVisible);
  // Keep the key and any unsubmitted model text out of the assistant's state.
  useAppControls(visible || modelChanged ? {
    scope: 'aiSettings',
    dirty: modelChanged ? 'Unsaved OpenRouter model' : undefined,
    modal: modelChanged,
    state: {
      thinking: thinking === 'model', modelChanged, credentials: 'learner only',
      ...(requestedModel && {requestedModelApplied: savedModel === requestedModel}),
    },
    actions: {
      discardModel: modelChanged && {
        label: 'Discard the unsaved model ID', confirm: 'Discard your unsaved OpenRouter model ID?',
        run: () => setModelDraft(model),
      },
      thinking: visible && !modelChanged && toggleSetting('Let the model think before answering',
        on => setThinking(on ? 'model' : 'off'), 'Change OpenRouter thinking settings? Costs may change.'),
      model: visible && !modelChanged && {
        label: 'Change the OpenRouter model by provider/model ID',
        args: {value: {type: 'string', maxLength: 160}},
        confirm: ({value}) => {
          if (!/^[a-z0-9._-]+\/[a-z0-9._:-]+$/i.test(value)) throw new Error('Use a provider/model ID.');
          return `Use ${value} for AI requests? This can interrupt practice and immediately send subtitles to the new provider. Text or audio processing may cost money.`;
        },
        run: async ({value}) => {
          await setModel(value);
          setRequestedModel(value);
        },
      },
    },
  } : null);

  return <SidebarSection title="OpenRouter AI">
    <div className="flex flex-col gap-2">
      <label htmlFor={keyId} className="text-sm text-white/85">API key</label>
      <div className="flex min-w-0 flex-row items-center gap-2">
        <input
          id={keyId}
          type={showApiKey ? "text" : "password"}
          placeholder="OpenRouter API key"
          autoComplete="off"
          spellCheck={false}
          value={apiKey}
          onChange={(e) => setApiKey(e.target.value)}
          className={SIDEBAR_FIELD_INPUT}
        />
        <Button type="secondary" size="small" className="shrink-0" onPress={() => setShowApiKey(!showApiKey)}>
          {showApiKey ? "Hide" : "Show"}
        </Button>
      </div>
      <div className="text-xs text-white/60">
        AI tools send text or audio to OpenRouter and the model provider. Get a key at{" "}
        <a href={OPENROUTER_KEYS_URL} target="_blank" rel="noreferrer" className="underline hover:text-white">
          openrouter.ai/keys
        </a>.
      </div>
      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-white/85">
        <a href={MITEIRU_PRIVACY_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-white">
          Privacy policy
        </a>
        <a href={`${MITEIRU_PRIVACY_URL}#report`} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-white">
          Report inappropriate AI output
        </a>
      </div>
    </div>
    <div className="flex flex-col gap-2">
      <label htmlFor={modelId} className="text-sm text-white/85">Model</label>
      <div className="flex min-w-0 flex-row items-center gap-2">
        <input
          id={modelId}
          type="text"
          placeholder={`e.g., ${DEFAULT_OPENROUTER_MODEL}`}
          spellCheck={false}
          value={modelDraft}
          onChange={(e) => setModelDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && canSaveModel) saveModel();
          }}
          className={SIDEBAR_FIELD_INPUT}
        />
        <Button type="primary" size="small" className="shrink-0" onPress={saveModel} disabled={!canSaveModel}>
          Save
        </Button>
      </div>
    </div>
    <SidebarSettingRow>
      <Toggle isChecked={thinking === "model"} onChange={(on) => setThinking(on ? "model" : "off")}
              label="Let the model think before answering"/>
      {/* The text toggles too; the switch alone is a small target. Keyboard users use the switch. */}
      <div className="min-w-0 flex-1 cursor-pointer select-none" onClick={() => setThinking(thinking === "model" ? "off" : "model")}>
        <div>Let the model think before answering</div>
        <div className="mt-0.5 text-xs text-white/60">
          Off: answers start sooner and cost less. On: slower, for models that answer better after thinking.
        </div>
      </div>
    </SidebarSettingRow>
  </SidebarSection>;
};
