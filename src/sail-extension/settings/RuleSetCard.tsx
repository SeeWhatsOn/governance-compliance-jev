import { useState } from "react";
import type { ChangeResult } from "./manage-rule-sets.ts";
import type { StoredRuleSet } from "../stored-settings.ts";
import { ErrorList } from "./ErrorList.tsx";

type RuleSetCardProps = {
  set: StoredRuleSet;
  onToggle: (enabled: boolean) => Promise<ChangeResult>;
  onSave: (text: string) => Promise<ChangeResult>;
  onDelete: () => Promise<ChangeResult>;
};

/** One rule set in the list: what it checks, an on/off switch, and edit and delete. */
export function RuleSetCard({ set, onToggle, onSave, onDelete }: RuleSetCardProps) {
  // In-flight form text only; the saved file always comes from storage through `set`.
  const [draft, setDraft] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const { file } = set;
  const ruleCount = file.rules.length;

  async function run(change: Promise<ChangeResult>, onDone: () => void) {
    const result = await change;
    setErrors(result.ok ? [] : result.errors);
    if (result.ok) onDone();
  }

  return (
    <li style={styles.card}>
      <div style={styles.header}>
        <label style={styles.toggle}>
          <input
            type="checkbox"
            checked={set.enabled}
            onChange={(event) => void run(onToggle(event.target.checked), () => {})}
          />
          <strong>{file.name}</strong>
        </label>
        <span>
          {ruleCount} {ruleCount === 1 ? "rule" : "rules"}
        </span>
      </div>
      <dl style={styles.watch}>
        <WatchRow label="Apps" values={file.watch.sourceAppIds} />
        <WatchRow label="Intents" values={file.watch.intents} />
        <WatchRow label="Context types" values={file.watch.contextTypes} />
      </dl>
      {draft === null ? (
        <div style={styles.actions}>
          <button type="button" onClick={() => setDraft(JSON.stringify(file, null, 2))}>
            Edit
          </button>
          {confirmingDelete ? (
            <>
              <button type="button" onClick={() => void run(onDelete(), () => {})}>
                Yes, delete “{file.name}”
              </button>
              <button type="button" onClick={() => setConfirmingDelete(false)}>
                Keep it
              </button>
            </>
          ) : (
            <button type="button" onClick={() => setConfirmingDelete(true)}>
              Delete
            </button>
          )}
        </div>
      ) : (
        <div>
          <textarea
            aria-label={`Rules file for ${file.name}`}
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            rows={14}
            style={styles.textarea}
          />
          <div style={styles.actions}>
            <button type="button" onClick={() => void run(onSave(draft), () => setDraft(null))}>
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(null);
                setErrors([]);
              }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}
      <ErrorList errors={errors} />
    </li>
  );
}

function WatchRow({ label, values }: { label: string; values: string[] }) {
  return (
    <>
      <dt>{label}</dt>
      <dd style={styles.dd}>{values.length === 0 ? "none" : values.join(", ")}</dd>
    </>
  );
}

const styles = {
  card: { listStyle: "none", border: "1px solid #8884", borderRadius: 6, padding: 12 },
  header: { display: "flex", justifyContent: "space-between", alignItems: "center" },
  toggle: { display: "flex", gap: 8, alignItems: "center" },
  watch: { display: "grid", gridTemplateColumns: "auto 1fr", gap: "2px 12px", margin: "8px 0" },
  dd: { margin: 0 },
  actions: { display: "flex", gap: 8, marginTop: 8 },
  textarea: { width: "100%", boxSizing: "border-box", fontFamily: "monospace" },
} as const;
