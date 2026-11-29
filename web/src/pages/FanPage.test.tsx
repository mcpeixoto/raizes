import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { mockFetch } from '../test/fixtures';
import { renderAt } from '../test/render';
import { fanTree } from '../test/vizFixtures';
import { FanPage } from './FanPage';

describe('FanPage', () => {
  it('draws a segment per known ancestor and faint ones for the gaps', async () => {
    const calls = mockFetch({ 'GET /api/people/p-root/tree': fanTree });
    renderAt('/leque/p-root?g=3', '/leque/:id?', <FanPage />);
    const fan = await screen.findByTestId('fan');
    expect(fan).toHaveAccessibleName('Leque de antepassados de Inês Marmelo');
    // 3 rings = 7 slots: root, 2 parents, 3 of 4 grandparents known.
    const people = fan.querySelectorAll('.fan-person');
    expect(people).toHaveLength(6);
    expect(fan.querySelectorAll('.fan-empty')).toHaveLength(1);
    expect(fan.querySelector('.fan-empty')?.getAttribute('data-n')).toBe('6');
    // Partners of the root are not ancestors.
    expect(within(fan).queryByText(/Tiago/)).toBeNull();
    // up = rings − 1, no descendants.
    expect(calls.some((c) => c.url.includes('/tree?up=2&down=0'))).toBe(true);
  });

  it('labels segments for keyboard users and opens or re-centres on Enter', async () => {
    mockFetch({ 'GET /api/people/p-root/tree': fanTree });
    renderAt('/leque/p-root?g=3', '/leque/:id?', <FanPage />);
    const dad = await screen.findByRole('link', { name: 'Rui Marmelo, 1960–, pai' });
    expect(dad).toHaveAttribute('tabindex', '0');
    expect(dad.querySelector('title')?.textContent).toBe('Rui Marmelo (1960–)');
    expect(screen.getByRole('link', { name: 'Clara Pinhão, 1962–, mãe' })).toHaveAttribute('data-n', '3');
    fireEvent.keyDown(dad, { key: 'Enter' });
    expect(await screen.findByText('outra página')).toBeInTheDocument();
  });

  it('defaults to the home person', async () => {
    const calls = mockFetch({
      'GET /api/settings': { home_person_id: 'p-root', tree_name: null },
      'GET /api/people/p-root/tree': fanTree,
    });
    renderAt('/leque', '/leque/:id?', <FanPage />);
    expect(await screen.findByTestId('fan')).toBeInTheDocument();
    // Default is 5 rings.
    expect(calls.some((c) => c.url.includes('/api/people/p-root/tree?up=4&down=0'))).toBe(true);
    expect(screen.getByLabelText('Gerações')).toHaveValue('5');
  });
});
