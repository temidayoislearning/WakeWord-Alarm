import { useCallback, useEffect, useRef, useState } from 'react';

import type { PhoneVoices } from '@/hooks/usePhoneVoices';
import type { AlarmDraft } from '@/lib/alarm';
import { inLanguage } from '@/lib/language';
import type { TranslationProblem } from '@/modules/wakeword-alarms/src/WakeWordAlarms';

/** Puts the alarm being edited into another language, and keeps track of how that is going. */
export function useTranslator(change: (next: Partial<AlarmDraft>) => void, foundVoices: PhoneVoices['found'], inUse: string[]) {
  /** The language being worked on, and whether it takes long enough to say why. */
  const [busy, setBusy] = useState<{ code: string; slow: boolean } | null>(null);
  const [problem, setProblem] = useState<{ code: string; kind: TranslationProblem } | null>(null);
  const latest = useRef(0);
  const last = useRef<{ draft: AlarmDraft; code: string } | null>(null);

  const cancel = useCallback(() => { latest.current++; setBusy(null); setProblem(null); }, []);
  useEffect(() => () => { latest.current++; }, []);

  /** Resolves to true once the alarm speaks `code`. */
  const translate = async (draft: AlarmDraft, code: string, mobileData = false) => {
    const turn = ++latest.current;
    last.current = { draft, code };
    const current = () => turn === latest.current;
    setProblem(null);
    setBusy({ code, slow: false });
    const timer = setTimeout(() => { if (current()) setBusy({ code, slow: true }); }, 1500);
    const result = await foundVoices().then((voices) => inLanguage(draft, code, voices, { mobileData, inUse })).catch(() => ({ problem: 'failed' as const, change: undefined }));
    clearTimeout(timer);
    if (!current()) return false; // other words or another language were picked meanwhile
    setBusy(null);
    if (result.problem) setProblem({ code, kind: result.problem });
    else change(result.change);
    return !result.problem;
  };

  /** The same words once more, after a problem. */
  const retry = async (mobileData: boolean) => (last.current ? translate(last.current.draft, last.current.code, mobileData) : false);

  return { busy, problem, translate, retry, cancel };
}

export type Translator = ReturnType<typeof useTranslator>;
