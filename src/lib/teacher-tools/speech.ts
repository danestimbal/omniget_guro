/** Splits text into sentences to read one at a time (and highlight). */
export function sentences(text: string, lang = "en"): string[] {
  const clean = text.replace(/\r/g, "");
  const out: string[] = [];
  const Seg = (Intl as unknown as { Segmenter?: typeof Intl.Segmenter }).Segmenter;
  for (const para of clean.split(/\n+/)) {
    if (!para.trim()) continue;
    if (Seg) {
      for (const s of new Seg(lang, { granularity: "sentence" }).segment(para)) {
        if (s.segment.trim()) out.push(s.segment.trim());
      }
    } else {
      out.push(...(para.match(/[^.!?]+[.!?]*["')\]]*\s*/g) ?? [para]).map((s) => s.trim()).filter(Boolean));
    }
  }
  // Very long sentences are split at commas so the voice never stops halfway.
  return out.flatMap((s) => (s.length <= 280 ? [s] : (s.match(/[^,;:]+[,;:]?\s*/g) ?? [s]).map((p) => p.trim()).filter(Boolean)));
}

/** Voices sorted with English and Filipino first, then by name. */
export function sortVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const rank = (v: SpeechSynthesisVoice) => (/^fil|^tl/i.test(v.lang) ? 0 : /^en/i.test(v.lang) ? 1 : 2);
  return voices.slice().sort((a, b) => rank(a) - rank(b) || a.lang.localeCompare(b.lang) || a.name.localeCompare(b.name));
}

/** The voice to start with: Filipino, then Philippine English, then other English, then the system default. */
export function preferredVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | undefined {
  const tests = [/^(fil|tl)\b/i, /^en-PH/i, /^en-US/i, /^en/i];
  for (const t of tests) {
    const local = voices.find((v) => t.test(v.lang) && v.localService);
    const any = voices.find((v) => t.test(v.lang));
    if (local || any) return local ?? any;
  }
  return voices.find((v) => v.default) ?? voices[0];
}
