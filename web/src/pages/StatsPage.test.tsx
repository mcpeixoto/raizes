import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { StatsDetails } from '../api/types';
import { StatsPage, niceMax } from './StatsPage';
import { mockFetch, summary } from '../test/fixtures';
import { renderAt } from '../test/render';

const details: StatsDetails = {
  by_decade: [
    { decade: 1910, births: 7, deaths: 2 },
    { decade: 1900, births: 4, deaths: 1 },
  ],
  top_surnames: [
    { surname: 'Ventoinha', count: 12 },
    { surname: 'Carriço', count: 6 },
  ],
  top_places: [{ place: 'Vila Inventada', count: 9 }],
  avg_lifespan: 71.4,
  oldest_ancestors: [summary('p-joaquim', 'Joaquim Ventoinha', 'M', 1870)],
  longest_lived: [{ ...summary('p-ana', 'Ana Lúcia Ventoinha', 'F', 1901), age: 96 }],
  max_generations: 6,
  tasks_open: 14,
  conflicts_open: 3,
};

describe('niceMax', () => {
  it('rounds up to 1, 2 or 5 times a power of ten', () => {
    expect(niceMax(7)).toBe(10);
    expect(niceMax(13)).toBe(20);
    expect(niceMax(41)).toBe(50);
    expect(niceMax(0)).toBe(1);
  });
});

describe('StatsPage', () => {
  it('renders the numbers from /api/stats/details', async () => {
    mockFetch({ 'GET /api/stats/details': details });
    renderAt('/estatisticas', '/estatisticas', <StatsPage />);
    expect(await screen.findByTestId('stat-lifespan')).toHaveTextContent('71,4 anos');
    expect(screen.getByTestId('stat-generations')).toHaveTextContent('6');
    expect(screen.getByTestId('stat-tasks')).toHaveTextContent('14');
    expect(screen.getByTestId('stat-conflicts')).toHaveTextContent('3');

    expect(screen.getByRole('img', { name: 'Gráfico de barras com nascimentos e óbitos de 1900 a 1910.' })).toBeInTheDocument();
    const rows = within(screen.getByTestId('decade-table')).getAllByRole('row').map((r) => r.textContent);
    expect(rows.slice(1)).toEqual(['190041', '191072']);

    const surnames = within(screen.getByTestId('top-surnames'));
    expect(surnames.getByRole('link', { name: 'Ventoinha' })).toHaveAttribute('href', '/pessoas?surname=Ventoinha');
    expect(screen.getByTestId('top-surnames')).toHaveTextContent('Ventoinha12');
    expect(within(screen.getByTestId('top-places')).getByRole('link', { name: 'Vila Inventada' })).toHaveAttribute('href', '/pessoas?place=Vila%20Inventada');
    expect(screen.getByRole('link', { name: /Joaquim Ventoinha/ })).toHaveAttribute('href', '/people/p-joaquim');
    expect(screen.getByTestId('longest-lived')).toHaveTextContent('96 anos');
  });
});
