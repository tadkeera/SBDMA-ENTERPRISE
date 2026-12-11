import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Footer } from './Layout';

describe('mandatory footer attribution', () => {
  it('links to ebda3-k.com in a new tab with noopener protection', () => {
    render(<Footer />);
    const link = screen.getByRole('link', { name: 'إبداع للاستضافة' });
    expect(link).toHaveAttribute('href', 'https://ebda3-k.com');
    expect(link).toHaveAttribute('target', '_blank');
    expect(link.getAttribute('rel') ?? '').toContain('noopener');
    expect(link.getAttribute('rel') ?? '').toContain('noreferrer');
    expect(screen.getByText(/تطوير:/)).toBeTruthy();
  });
});
