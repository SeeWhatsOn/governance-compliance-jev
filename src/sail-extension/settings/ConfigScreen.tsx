import { startTransition, Suspense, use, useState } from "react";
import { ErrorList } from "./ErrorList.tsx";
import {
  addRuleSet,
  deleteRuleSet,
  editRuleSet,
  setRuleSetEnabled,
  type ChangeResult,
} from "./manage-rule-sets.ts";
import { ruleIdClashes } from "./rule-id-clashes.ts";
import { RuleSetCard } from "./RuleSetCard.tsx";
import type { SailExtensionConfigProps, SailExtensionStorage } from "../sail-contract.ts";
import {
  readEngineSettings,
  readRuleSets,
  saveEngineSettings,
  type EngineSettings,
  type StoredRuleSets,
} from "../stored-settings.ts";

type Settings = { sets: StoredRuleSets; engine: EngineSettings | null };

async function loadSettings(storage: SailExtensionStorage): Promise<Settings> {
  const [sets, engine] = await Promise.all([readRuleSets(storage), readEngineSettings(storage)]);
  return { sets, engine };
}

// This file is bundled into `ui.js`, so its URL is the engine's. The check calls the same engine.
const engineOrigin = new URL(import.meta.url).origin;

/** Sail's settings screen for the governance extension. Everything shown is read from `storage`. */
export function ConfigScreen({ storage }: SailExtensionConfigProps) {
  // Storage is the only state that matters, so each change reloads it rather than patching a copy.
  // The promise lives here, above the Suspense boundary, so suspending never re-creates it.
  const [settings, setSettings] = useState(() => loadSettings(storage));
  const reload = () => startTransition(() => setSettings(loadSettings(storage)));
  return (
    <div style={styles.screen}>
      <Suspense fallback={<p>Loading governance settings…</p>}>
        <SettingsPanel settings={settings} storage={storage} reload={reload} />
      </Suspense>
    </div>
  );
}

type PanelProps = {
  settings: Promise<Settings>;
  storage: SailExtensionStorage;
  reload: () => void;
};

function SettingsPanel({ settings, storage, reload }: PanelProps) {
  const { sets, engine } = use(settings);
  const clashes = ruleIdClashes(sets);

  // Runs a change, then re-reads storage so the screen shows what was actually saved.
  async function change(result: Promise<ChangeResult>): Promise<ChangeResult> {
    const done = await result;
    if (done.ok) reload();
    return done;
  }

  return (
    <>
      <EngineSection saved={engine} storage={storage} reload={reload} />
      <section>
        <h3>Rule sets</h3>
        {clashes.length > 0 && (
          <div role="status" style={styles.warning}>
            <p style={{ margin: 0 }}>Switched-on rule sets share rule ids:</p>
            <ul style={{ margin: 0 }}>
              {clashes.map((clash) => (
                <li key={clash}>{clash}</li>
              ))}
            </ul>
          </div>
        )}
        {Object.keys(sets).length === 0 ? (
          <p>No rule sets yet. Paste a rules file from the Gemara skill below.</p>
        ) : (
          <ul style={styles.list}>
            {Object.values(sets).map((set) => (
              <RuleSetCard
                key={set.id}
                set={set}
                onToggle={(enabled) => change(setRuleSetEnabled(storage, set.id, enabled))}
                onSave={(text) => change(editRuleSet(storage, set.id, text))}
                onDelete={() => change(deleteRuleSet(storage, set.id))}
              />
            ))}
          </ul>
        )}
        <PasteSection add={(text) => change(addRuleSet(storage, text))} />
      </section>
    </>
  );
}

type EngineSectionProps = {
  saved: EngineSettings | null;
  storage: SailExtensionStorage;
  reload: () => void;
};

function EngineSection({ saved, storage, reload }: EngineSectionProps) {
  const [engineId, setEngineId] = useState(saved?.engineId ?? "");
  const [apiKey, setApiKey] = useState(saved?.apiKey ?? "");
  const [errors, setErrors] = useState<string[]>([]);
  const [savedNote, setSavedNote] = useState(false);

  async function save() {
    const result = await saveEngineSettings(storage, { engineId, apiKey });
    setErrors(result.ok ? [] : result.errors);
    setSavedNote(result.ok);
    if (result.ok) reload();
  }

  return (
    <section>
      <h3>Engine</h3>
      <p style={styles.hint}>Engine URL: {engineOrigin}</p>
      <label style={styles.field}>
        Engine ID
        <input value={engineId} onChange={(event) => setEngineId(event.target.value)} />
      </label>
      <label style={styles.field}>
        API key
        <input type="password" value={apiKey} onChange={(event) => setApiKey(event.target.value)} />
      </label>
      <button type="button" onClick={() => void save()}>
        Save engine settings
      </button>
      {savedNote && <span style={styles.hint}> Saved.</span>}
      <ErrorList errors={errors} />
    </section>
  );
}

function PasteSection({ add }: { add: (text: string) => Promise<ChangeResult> }) {
  const [text, setText] = useState("");
  const [errors, setErrors] = useState<string[]>([]);

  async function submit() {
    const result = await add(text);
    setErrors(result.ok ? [] : result.errors);
    if (result.ok) setText("");
  }

  return (
    <div style={{ marginTop: 16 }}>
      <label style={styles.field}>
        Paste a rules file
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          rows={8}
          placeholder='{ "name": "…", "rulesHash": "sha256:…", "watch": { … }, "rules": [ … ] }'
          style={styles.textarea}
        />
      </label>
      <button type="button" disabled={text.trim() === ""} onClick={() => void submit()}>
        Add rule set
      </button>
      <ErrorList errors={errors} />
    </div>
  );
}

const styles = {
  screen: { fontFamily: "system-ui, sans-serif", fontSize: 14, maxWidth: 720 },
  field: { display: "flex", flexDirection: "column", gap: 4, marginBottom: 8 },
  hint: { opacity: 0.7 },
  list: { display: "flex", flexDirection: "column", gap: 8, padding: 0 },
  warning: { border: "1px solid #e0a800", borderRadius: 6, padding: 8, marginBottom: 8 },
  textarea: { width: "100%", boxSizing: "border-box", fontFamily: "monospace" },
} as const;
