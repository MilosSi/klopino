import { cn } from '../lib/cn';

/** The Klopino brand wordmark — a fixed proper noun, identical in every locale. */
export function Wordmark({ className }: { className?: string }) {
  return <span className={cn('font-display font-bold text-primary', className)}>Klopino</span>;
}
