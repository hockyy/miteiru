// components/GistManager.tsx
import React, {useState, useCallback} from 'react';
import {Button} from "../Utils/Button";
import {useStoreData} from "../../hooks/useStoreData";
import {SIDEBAR_FIELD_INPUT} from "../VideoPlayer/SidebarShell";
import {announceLearningStateChanged} from "../../utils/learningStateEvents";

interface GistManagerProps {
  lang: string;
}

export const GistManager: React.FC<GistManagerProps> = ({lang}) => {
  const [githubUsername, setGithubUsername] = useStoreData('github.username', '');
  const [githubToken, setGithubToken] = useStoreData('github.token', '');
  const [showToken, setShowToken] = useState(false);
  const [isLoading, setIsLoading] = useState(false);

  const saveLearningHandler = useCallback(async () => {
    if (!githubToken) {
      alert('Please enter a GitHub token first.');
      return;
    }

    setIsLoading(true);
    try {
      const val = await window.backend.invoke('loadLearningState', lang);
      const filename = `learning_state_${lang}.json`;
      const description = `Learning state for ${lang}`;
      // Secret gist: unlisted, though anyone with the URL can still open it.
      const isPublic = false;
      const result = await window.backend.invoke('createGitHubGist', filename, JSON.stringify(val), description, isPublic, githubToken);

      if (!result.success) {
        alert('Could not save to GitHub. Check your connection and the token’s gist permission.');
        return;
      }
      alert('Learning state saved to a secret Gist. Anyone with its link can read it.');
      await window.miteiru.openExternal(result.gistUrl);
    } catch {
      alert('Could not finish saving. Check your GitHub Gists before trying again.');
    } finally {
      setIsLoading(false);
    }
  }, [lang, githubToken]);

  const loadLearningHandler = useCallback(async () => {
    if (!githubUsername) {
      alert('Please enter a GitHub username first.');
      return;
    }

    if (!githubToken) {
      alert('Please enter a GitHub token first.');
      return;
    }

    setIsLoading(true);
    try {
      const result = await window.backend.invoke('loadGitHubGists', githubUsername, githubToken);

      if (!result.success) {
        alert('Could not list your Gists. Check your connection and the token’s gist permission.');
        return;
      }

      const learningStateGist = result.gists.find((gist: any) =>
          gist.description?.includes(`Learning state for ${lang}`)
      );

      if (!learningStateGist) {
        alert('No matching learning state Gist found.');
        return;
      }
      await window.miteiru.openExternal(learningStateGist.html_url);

      const gistContent = await window.backend.invoke('getGitHubGistContent', learningStateGist.id, githubToken);
      if (!gistContent.success) {
        alert('Could not read this Gist. Check your connection and try again.');
        return;
      }

      const content = gistContent.gist.files[0].content;
      const parsed = JSON.parse(content);
      await window.backend.invoke("updateContentBatch", parsed, lang);
      announceLearningStateChanged(lang);

      alert('Learning state loaded successfully!');
    } catch {
      alert('Could not restore your learning state. Check that the Gist contains a valid Miteiru backup.');
    } finally {
      setIsLoading(false);
    }
  }, [githubUsername, githubToken, lang]);

  const openTokenCreationPage = () => {
    window.backend.invoke('open-external', 'https://github.com/settings/tokens/new');
  };

  return (
      <div className="flex flex-col gap-2 w-full">
        <div className="flex flex-row gap-2 items-center">
          <input
              type="text"
              placeholder="GitHub Username"
              value={githubUsername}
              onChange={(e) => setGithubUsername(e.target.value)}
              className={SIDEBAR_FIELD_INPUT}
          />
        </div>
        <div className="flex flex-row gap-2 items-center">
          <input
              type={showToken ? "text" : "password"}
              placeholder="GitHub Token"
              autoComplete="off"
              spellCheck={false}
              value={githubToken}
              onChange={(e) => setGithubToken(e.target.value)}
              className={SIDEBAR_FIELD_INPUT}
          />
          <Button
              type="secondary"
              size="small"
              className="shrink-0"
              onPress={() => setShowToken(!showToken)}
          >
            {showToken ? "Hide" : "Show"}
          </Button>
        </div>
        <div className="text-sm text-amber-200 mb-2">
          <strong>Your GitHub token only needs the gist permission.</strong>
          <p>Saving uploads your learning state to a secret Gist. Anyone with the link can read it.</p>
          <a
              href="#"
              onClick={openTokenCreationPage}
              className="text-blue-400 hover:text-blue-300 underline"
          >
            Create a new GitHub token
          </a>
        </div>
        <Button
            type={"primary"}
            className={"w-full min-w-0 max-w-full"}
            onPress={saveLearningHandler}
            disabled={isLoading}
        >
          {isLoading ? 'Saving...' : 'Save to Gist'}
        </Button>
        <Button
            type={"secondary"}
            className={"w-full min-w-0 max-w-full"}
            onPress={loadLearningHandler}
            disabled={isLoading}
        >
          {isLoading ? 'Loading...' : 'Load from Gist'}
        </Button>
      </div>
  );
};
