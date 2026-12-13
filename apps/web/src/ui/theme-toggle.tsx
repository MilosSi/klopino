import { Moon, Sun } from '@phosphor-icons/react';
import { useTheme } from '../lib/theme-context';
import { Button } from './button';

/**
 * Theme switch. `className`/`iconSize` are opt-in restyle hooks (the admin
 * topbar renders it as a 38×38 bordered tile) — without them the venue look
 * is unchanged.
 */
export function ThemeToggle({
  className,
  iconSize = 18,
}: {
  className?: string;
  iconSize?: number;
}) {
  const { theme, toggle } = useTheme();
  const dark = theme === 'dark';
  return (
    <Button
      variant="ghost"
      size="sm"
      onClick={toggle}
      className={className}
      aria-label={dark ? 'Pređi na svetlu temu' : 'Pređi na tamnu temu'}
    >
      {dark ? <Sun size={iconSize} weight="bold" /> : <Moon size={iconSize} weight="bold" />}
    </Button>
  );
}
