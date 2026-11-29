import { fireEvent, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { EventRec, PersonSummary } from '../api/types';
import { mockFetch, summary } from '../test/fixtures';
import { renderAt } from '../test/render';
import { fanTree } from '../test/vizFixtures';
import { PAGE_SIZE, TimelinePage } from './TimelinePage';

// Invented people only.
const ts = '2026-01-01T00:00:00.000Z';
const people: PersonSummary[] = fanTree.people.map((p) => ({ ...p, death_year: p.id === 'p-gf' ? 2001 : null }));
const marriage: EventRec = {
  id: 'e-marr', person_id: null, family_id: 'f-paternal', type: 'MARR', custom_type: null, date: '12 JUN 1955',
  date_sort: 19550612, place: 'Aldeia Imaginária', description: null, notes: null, created_at: ts, updated_at: ts,
};

function routes(extra: Record<string, unknown> = {}) {
  return mockFetch({
    'GET /api/people': (url: string) =>
      url.includes('surname=Marmelo')
        ? { items: people.filter((p) => p.display_name.endsWith('Marmelo')), total: 3 }
        : { items: people, total: people.length },
    'GET /api/events': { items: [marriage] },
    'GET /api/families/f-paternal': { id: 'f-paternal', partner1_id: 'p-gf', partner2_id: 'p-gm', children: [] },
    'GET /api/surnames': { items: [{ surname: 'Marmelo', count: 3 }, { surname: 'Pinhão', count: 2 }] },
    'GET /api/settings': { home_person_id: 'p-mum', tree_name: null },
    'GET /api/people/p-mum/tree': fanTree,
    ...extra,
  });
}

const decades = () => screen.getAllByRole('heading', { level: 2 }).map((h) => h.textContent);

describe('TimelinePage', () => {
  it('groups births, deaths and events by decade, newest first', async () => {
    routes();
    renderAt('/cronologia', '/cronologia', <TimelinePage />);
    expect(await screen.findByText('9 registos')).toBeInTheDocument();
    expect(decades()).toEqual(['Década de 2000', 'Década de 1990', 'Década de 1980', 'Década de 1960', 'Década de 1950', 'Década de 1930']);
    const fifties = screen.getByRole('heading', { name: 'Década de 1950' }).closest('section')!;
    expect(within(fifties).getByText('Casamento')).toBeInTheDocument();
    expect(within(fifties).getByRole('link', { name: 'Abílio Marmelo' })).toHaveAttribute('href', '/people/p-gf');
    expect(within(fifties).getByRole('link', { name: 'Dores Quintal' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Mais antigos primeiro' }));
    expect(decades()[0]).toBe('Década de 1930');
  });

  it('filters by type and by surname', async () => {
    routes();
    renderAt('/cronologia', '/cronologia', <TimelinePage />);
    await screen.findByText('9 registos');
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'DEAT' } });
    expect(screen.getByText('1 registos')).toBeInTheDocument();
    expect(decades()).toEqual(['Década de 2000']);

    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: '' } });
    fireEvent.change(screen.getByLabelText('Apelido'), { target: { value: 'Marmelo' } });
    // Inês, Rui, Abílio births + Abílio's death + the marriage he is in.
    expect(await screen.findByText('5 registos')).toBeInTheDocument();
  });

  it('keeps only direct ancestors of the home person', async () => {
    routes();
    renderAt('/cronologia?meus=1', '/cronologia', <TimelinePage />);
    // Clara (home) and her mother Benedita; not Clara's partner Rui nor her daughter Inês.
    expect(await screen.findByText('2 registos')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clara Pinhão' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Benedita Pinhão' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Rui Marmelo' })).toBeNull();
  });

  it('pages long timelines', async () => {
    const many = Array.from({ length: 600 }, (_, i) => summary(`p-${i}`, `Pessoa Inventada ${i}`, 'U', 1800 + (i % 200)));
    mockFetch({
      'GET /api/people': { items: many, total: many.length },
      'GET /api/events': { items: [] },
      'GET /api/surnames': { items: [] },
      'GET /api/settings': { home_person_id: null, tree_name: null },
    });
    renderAt('/cronologia', '/cronologia', <TimelinePage />);
    expect(await screen.findByText('600 registos')).toBeInTheDocument();
    expect(screen.getAllByRole('listitem')).toHaveLength(PAGE_SIZE);
    expect(screen.getAllByText('Página 1 de 3').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Seguinte/ }));
    expect(screen.getAllByText('Página 2 de 3').length).toBeGreaterThan(0);
  });
});
