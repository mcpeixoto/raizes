import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PeoplePage, peopleQuery } from './PeoplePage';
import { mockFetch, summary } from '../test/fixtures';
import { renderAt } from '../test/render';

const people = [
  { ...summary('p-ana', 'Ana Lúcia Ventoinha', 'F', 1901), death_year: 1980, birth_place: 'Vila Inventada', is_living: false },
  { ...summary('p-zeca', 'Zeca Carriço', 'M', 1927), birth_place: 'Porto Fictício', is_living: true },
];

describe('peopleQuery', () => {
  it('maps the URL to API filters and drops bad values', () => {
    expect(peopleQuery(new URLSearchParams('q=ana&surname=Ventoinha&place=Vila&born_from=1900&born_to=19x0&living=false&sort=-birth&page=3'))).toEqual({
      q: 'ana', surname: 'Ventoinha', place: 'Vila', born_from: 1900, born_to: undefined, living: false, sort: '-birth', limit: 25, offset: 50,
    });
    expect(peopleQuery(new URLSearchParams('sort=evil&living=maybe'))).toMatchObject({ sort: 'name', living: undefined, offset: 0 });
  });
});

describe('PeoplePage', () => {
  it('sends the URL filters to /api/people and lists the results', async () => {
    const calls = mockFetch({ 'GET /api/people': { items: people, total: 2 } });
    renderAt('/pessoas?surname=Ventoinha&born_from=1900&living=false&sort=birth', '/pessoas', <PeoplePage />);
    const rows = await screen.findAllByTestId('person-row');
    expect(rows).toHaveLength(2);
    expect(calls[0].url).toBe('/api/people?surname=Ventoinha&born_from=1900&living=false&sort=birth&limit=25&offset=0');
    expect(within(rows[0]).getByRole('link', { name: /Ana Lúcia Ventoinha/ })).toHaveAttribute('href', '/people/p-ana');
    expect(rows[0]).toHaveTextContent('1980');
    expect(rows[1]).toHaveTextContent('Vivo/a');
    expect(screen.getByText('2 pessoas')).toBeInTheDocument();
    // The form shows what the URL holds.
    expect(screen.getByLabelText('Apelido')).toHaveValue('Ventoinha');
    expect(screen.getByLabelText('Estado')).toHaveValue('false');
  });

  it('rebuilds the query when filters change', async () => {
    const calls = mockFetch({ 'GET /api/people': { items: people, total: 2 } });
    renderAt('/pessoas', '/pessoas', <PeoplePage />);
    await screen.findAllByTestId('person-row');
    expect(calls[0].url).toBe('/api/people?sort=name&limit=25&offset=0');

    await userEvent.type(screen.getByLabelText('Local'), 'Porto');
    await waitFor(() => expect(calls.at(-1)!.url).toBe('/api/people?place=Porto&sort=name&limit=25&offset=0'));

    await userEvent.selectOptions(screen.getByLabelText('Estado'), 'true');
    await waitFor(() => expect(calls.at(-1)!.url).toBe('/api/people?place=Porto&living=true&sort=name&limit=25&offset=0'));

    await userEvent.click(screen.getByRole('button', { name: /Nascimento/ }));
    await waitFor(() => expect(calls.at(-1)!.url).toBe('/api/people?place=Porto&living=true&sort=birth&limit=25&offset=0'));
    await userEvent.click(screen.getByRole('button', { name: /Nascimento/ }));
    await waitFor(() => expect(calls.at(-1)!.url).toContain('sort=-birth'));
  });

  it('pages through results', async () => {
    const calls = mockFetch({ 'GET /api/people': { items: people, total: 60 } });
    renderAt('/pessoas', '/pessoas', <PeoplePage />);
    await screen.findAllByTestId('person-row');
    expect(screen.getByText('Página 1 de 3')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /Seguinte/ }));
    await waitFor(() => expect(calls.at(-1)!.url).toBe('/api/people?sort=name&limit=25&offset=25'));
  });

  it('explains an empty result', async () => {
    mockFetch({ 'GET /api/people': { items: [], total: 0 } });
    renderAt('/pessoas?surname=Ninguém', '/pessoas', <PeoplePage />);
    expect(await screen.findByText('Ninguém encontrado')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Limpar filtros/ })).toBeInTheDocument();
  });
});
