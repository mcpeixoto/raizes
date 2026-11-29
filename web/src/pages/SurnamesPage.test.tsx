import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { SurnamesPage, groupSurnames, letterOf } from './SurnamesPage';
import { mockFetch } from '../test/fixtures';
import { renderAt } from '../test/render';

const items = [
  { surname: 'Ventoinha', count: 12 },
  { surname: 'Ávila Inventada', count: 3 },
  { surname: 'abrunho', count: 5 },
  { surname: 'Carriço', count: 9 },
  { surname: 'Çapateiro', count: 1 },
  { surname: "d'Ourém Fictício", count: 2 },
  { surname: '123', count: 1 },
];

describe('groupSurnames', () => {
  it('groups by first letter without accents, A–Z then #, sorted inside', () => {
    expect(letterOf('Ávila')).toBe('A');
    expect(letterOf('Çapateiro')).toBe('C');
    const g = groupSurnames(items);
    expect(g.map((x) => x.letter)).toEqual(['A', 'C', 'D', 'V', '#']);
    expect(g[0].items.map((x) => x.surname)).toEqual(['abrunho', 'Ávila Inventada']);
    expect(g[1].items.map((x) => x.surname)).toEqual(['Çapateiro', 'Carriço']);
    expect(g[4].items.map((x) => x.surname)).toEqual(['123']);
  });
});

describe('SurnamesPage', () => {
  it('renders the A–Z bar and links each surname to /pessoas', async () => {
    mockFetch({ 'GET /api/surnames': { items } });
    renderAt('/apelidos', '/apelidos', <SurnamesPage />);
    const link = await screen.findByRole('link', { name: 'Ventoinha, 12 pessoas' });
    expect(link).toHaveAttribute('href', '/pessoas?surname=Ventoinha');
    const bar = screen.getByRole('navigation', { name: 'Saltar para a letra' });
    expect(within(bar).getByRole('link', { name: 'V' })).toHaveAttribute('href', '#letra-V');
    expect(within(bar).queryByRole('link', { name: 'B' })).toBeNull();
    expect(screen.getByRole('heading', { name: 'A' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Filtrar apelidos'), 'avila');
    expect(screen.getByRole('link', { name: /Ávila Inventada/ })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Ventoinha/ })).toBeNull();
  });
});
