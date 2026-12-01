import { Toaster as Sonner } from 'sonner';
import { useTheme } from '@/components/theme-provider';

/** Toaster do sonner seguindo o tema do app (adaptado do shadcn, sem next-themes). */
function Toaster(props) {
  const { theme } = useTheme();

  return (
    <Sonner
      theme={theme}
      className="toaster group"
      style={{
        '--normal-bg': 'var(--popover)',
        '--normal-text': 'var(--popover-foreground)',
        '--normal-border': 'var(--border)',
      }}
      {...props}
    />
  );
}

export { Toaster };
