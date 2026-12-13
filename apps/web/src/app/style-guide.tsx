import { Badge } from '../ui/badge';
import { Button } from '../ui/button';
import { Card } from '../ui/card';
import { Input } from '../ui/input';
import { ThemeToggle } from '../ui/theme-toggle';
import { formatPrice } from '../lib/format';

/**
 * Living style reference for the Klopino design system. Not a shipped
 * screen — real screens have routing + i18n. This page
 * renders the real components so the look + light/dark theming can be reviewed.
 */
function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mt-8">
      <p className="mb-3 text-xs font-semibold tracking-[0.08em] text-primary-text uppercase">
        {title}
      </p>
      {children}
    </section>
  );
}

export function StyleGuide() {
  return (
    <div className="min-h-screen bg-bg text-ink">
      <div className="mx-auto max-w-2xl px-5 py-8">
        <header className="flex items-center gap-3">
          <span className="font-display text-2xl font-bold text-primary">Klopino</span>
          <span className="text-sm text-muted">dizajn sistem</span>
          <div className="ml-auto">
            <ThemeToggle />
          </div>
        </header>

        {/* Buyer hero: the surprise-bag deal card */}
        <Section title="Kesa — kartica za kupca">
          <Card className="max-w-sm">
            <p className="text-xs font-semibold tracking-[0.08em] text-primary-text uppercase">
              Pekara · 350 m
            </p>
            <h3 className="mt-1 font-display text-xl font-bold">Iznenađenje iz furune</h3>
            <p className="text-sm text-muted">Preuzimanje danas 19:30–20:30</p>
            <div className="mt-3 flex items-baseline gap-2">
              <span className="font-display text-2xl font-bold text-primary">
                {formatPrice(400, 'sr')}
              </span>
              <span className="text-muted line-through">1.200</span>
              <Badge tone="accent" className="ml-auto">
                ušteda 800
              </Badge>
            </div>
            <Button full className="mt-3">
              Rezerviši kesu
            </Button>
          </Card>
        </Section>

        {/* Venue panel: a reservation row + pickup code */}
        <Section title="Lokal — preuzimanje">
          <Card className="max-w-sm">
            <div className="flex items-center gap-3">
              <span className="rounded-sm border border-border bg-surface-2 px-2 py-1 font-mono text-base font-bold tracking-[0.12em]">
                8421
              </span>
              <div className="flex-1">
                <p className="text-sm font-medium">rezervisano 18:40</p>
                <Badge tone="warning">ČEKA</Badge>
              </div>
              <Button variant="success" size="sm">
                Preuzeto
              </Button>
              <Button variant="danger" size="sm">
                Nije došao
              </Button>
            </div>
          </Card>
        </Section>

        {/* Component reference */}
        <Section title="Dugmad">
          <div className="flex flex-wrap items-center gap-2">
            <Button>Primarno</Button>
            <Button variant="secondary">Sekundarno</Button>
            <Button variant="ghost">Ghost</Button>
            <Button variant="success">Preuzeto</Button>
            <Button variant="danger">Nije došao</Button>
          </div>
        </Section>

        <Section title="Statusi">
          <div className="flex flex-wrap gap-2">
            <Badge tone="success">PREUZETO</Badge>
            <Badge tone="warning">ČEKA</Badge>
            <Badge tone="danger">NIJE DOŠAO</Badge>
            <Badge tone="info">INFO</Badge>
            <Badge tone="neutral">NEUTRALNO</Badge>
            <Badge tone="accent">UŠTEDA</Badge>
          </div>
        </Section>

        <Section title="Polje">
          <Input placeholder="npr. email@example.com" className="max-w-sm" />
        </Section>
      </div>
    </div>
  );
}
