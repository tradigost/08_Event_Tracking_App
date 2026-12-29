import React from 'react';
import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

interface ThemeToggleProps {
  variant?: 'light' | 'dark';
  compact?: boolean;
}

export const ThemeToggle: React.FC<ThemeToggleProps> = ({
  variant = 'light',
  compact = false,
}) => {
  const { isDark, toggleTheme } = useTheme();

  const icon = isDark ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />;
  const label = isDark ? 'Gündüz temasına geç' : 'Gece temasına geç';
  const text = isDark ? 'Gündüz' : 'Gece';

  const baseClasses =
    'inline-flex items-center gap-1.5 whitespace-nowrap rounded-lg font-semibold transition-colors cursor-pointer';
  const variantClasses =
    variant === 'dark'
      ? 'bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700'
      : 'bg-white hover:bg-slate-50 text-slate-700 border border-slate-200';
  const compactClasses = compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className={`${baseClasses} ${variantClasses} ${compactClasses}`}
    >
      {icon}
      {text}
    </button>
  );
};
