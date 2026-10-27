import { useState } from "react";
import type { SettingsResult } from "../stored-settings.ts";

/**
 * Runs settings changes for one part of the screen and keeps the errors of the last one.
 * `onDone` runs only when the change succeeded.
 */
export function useSettingsChange() {
  const [errors, setErrors] = useState<string[]>([]);

  async function run(change: Promise<SettingsResult>, onDone: () => void = () => {}) {
    const result = await change;
    setErrors(result.ok ? [] : result.errors);
    if (result.ok) onDone();
  }

  return { errors, run, clearErrors: () => setErrors([]) };
}
