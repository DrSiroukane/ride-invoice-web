import { Monitor, Moon, Sun } from 'lucide-react';
import { t } from '../lib/i18n';
import type { UiLang } from '../types';
import type { ThemeMode } from './AccountTab';

interface Props {
  lang: UiLang;
  theme: ThemeMode;
  onChange: (theme: ThemeMode) => void;
}

export function ThemeSwitcher({ lang, theme, onChange }: Props) {
  const options: Array<{ id: ThemeMode; icon: typeof Sun; title: string }> = [
    { id: 'light', icon: Sun, title: t(lang, 'themeLight') },
    { id: 'dark', icon: Moon, title: t(lang, 'themeDark') },
    { id: 'system', icon: Monitor, title: t(lang, 'themeSystem') },
  ];

  return (
    <div
      className="inline-flex items-center gap-0.5 bg-slate-100 dark:bg-slate-800 p-0.5 rounded-lg"
      role="group"
      aria-label="Theme"
    >
      {options.map(({ id, icon: Icon, title }) => (
        <button
          key={id}
          type="button"
          onClick={() => onChange(id)}
          title={title}
          aria-label={title}
          className={`p-1.5 rounded-md transition ${
            theme === id
              ? 'bg-white dark:bg-slate-700 text-emerald-700 dark:text-emerald-300 shadow-xs'
              : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Icon className="h-3.5 w-3.5" />
        </button>
      ))}
    </div>
  );
}
