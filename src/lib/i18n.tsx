import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { EditorSource, NoteColor } from '../types';

export type Language = 'pt' | 'en';

interface I18nContextValue {
  lang: Language;
  locale: 'pt-BR' | 'en-US';
  setLang: (next: Language) => void;
  toggleLang: () => void;
  t: (pt: string, en: string) => string;
  colorLabel: (color: NoteColor) => string;
  editorLabel: (source: EditorSource) => string;
}

const I18nContext = createContext<I18nContextValue | null>(null);

const COLOR_LABELS: Record<NoteColor, { pt: string; en: string }> = {
  default: { pt: 'Papel', en: 'Paper' },
  butter: { pt: 'Âmbar', en: 'Amber' },
  sage: { pt: 'Sálvia', en: 'Sage' },
  sky: { pt: 'Céu', en: 'Sky' },
  blush: { pt: 'Coral', en: 'Blush' },
  lavender: { pt: 'Lavanda', en: 'Lavender' },
  sand: { pt: 'Areia', en: 'Sand' },
};

function getInitialLanguage(): Language {
  if (typeof window === 'undefined') return 'pt';
  try {
    const stored = localStorage.getItem('mykeep_lang');
    if (stored === 'en' || stored === 'pt') return stored;
  } catch {
    // Ignore storage access errors
  }
  return 'pt';
}

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  const [lang, setLangState] = useState<Language>(getInitialLanguage);

  useEffect(() => {
    document.documentElement.lang = lang === 'en' ? 'en' : 'pt-BR';
    try {
      localStorage.setItem('mykeep_lang', lang);
    } catch {
      // Ignore storage errors
    }
  }, [lang]);

  const setLang = useCallback((next: Language) => {
    setLangState(next);
  }, []);

  const toggleLang = useCallback(() => {
    setLangState((prev) => (prev === 'pt' ? 'en' : 'pt'));
  }, []);

  const value = useMemo<I18nContextValue>(() => {
    const locale = lang === 'en' ? 'en-US' : 'pt-BR';
    return {
      lang,
      locale,
      setLang,
      toggleLang,
      t: (pt: string, en: string) => (lang === 'en' ? en : pt),
      colorLabel: (color: NoteColor) =>
        lang === 'en' ? COLOR_LABELS[color]?.en ?? 'Paper' : COLOR_LABELS[color]?.pt ?? 'Papel',
      editorLabel: (source: EditorSource) => {
        if (source === 'claude') return 'Claude';
        if (source === 'antigravity') return 'Antigravity';
        if (source === 'ai-organizer') return lang === 'en' ? 'Auto-organizer' : 'Auto-organizador';
        return lang === 'en' ? 'You' : 'Você';
      },
    };
  }, [lang, setLang, toggleLang]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18nContextValue {
  const ctx = useContext(I18nContext);
  if (!ctx) {
    throw new Error('useI18n must be used within LanguageProvider');
  }
  return ctx;
}
