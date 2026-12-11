import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Footer } from './Layout';

describe('mandatory footer attribution', () => {
  it('links to the Tadkrah brand in a new tab with noopener protection', () => {
    render(<Footer />);
    const link = screen.getByRole('link', { name: 'تذكرة للحلول البرمجية' });
    expect(link).toHaveAttribute('href', 'https://link.gettap.co/tadkrah');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel') ?? '').toContain('noopener');
    expect(link.getAttribute('rel') ?? '').toContain('noreferrer');
    expect(screen.getByText(/تطوير:/)).toBeTruthy();
  });
});
