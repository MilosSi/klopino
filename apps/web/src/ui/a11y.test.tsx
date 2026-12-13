import { render } from '@testing-library/react';
import { axe } from 'jest-axe';
import { describe, expect, it } from 'vitest';
import { ThemeProvider } from '../lib/theme';
import { Badge } from './badge';
import { Button } from './button';
import { Input } from './input';
import { SelectMenu } from './select-menu';
import { ThemeToggle } from './theme-toggle';

// jsdom has no layout, so axe skips color-contrast here (that's the token test's
// job). This guards STRUCTURE: roles, names, labels, aria.
describe('core components — structural a11y', () => {
  it('a composed UI has no axe violations', async () => {
    const { container } = render(
      <ThemeProvider>
        <main>
          <h1>Klopino</h1>
          <Button>Rezerviši kesu</Button>
          <Button variant="success">Preuzeto</Button>
          <Button variant="danger">Nije došao</Button>
          <Badge tone="success">PREUZETO</Badge>
          <label htmlFor="email">Email</label>
          <Input id="email" type="email" />
          <SelectMenu
            id="venue"
            ariaLabel="Lokal"
            value="a"
            onValueChange={() => undefined}
            options={[
              { value: 'a', label: 'Pekara A' },
              { value: 'b', label: 'Pekara B' },
            ]}
          />
          <ThemeToggle />
        </main>
      </ThemeProvider>,
    );
    const results = await axe(container);
    expect(results).toHaveNoViolations();
  });
});
