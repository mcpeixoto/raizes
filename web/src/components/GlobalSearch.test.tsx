import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router-dom';
import { describe, expect, it } from 'vitest';
import { I18nProvider } from '../i18n';
import { mockFetch, summary } from '../test/fixtures';
import { GlobalSearch } from './GlobalSearch';

function Person() {
  const { id } = useParams();
  return <p>ficha {id}</p>;
}

function setup() {
  const calls = mockFetch({
    'GET /api/people': {
      items: [summary('p-ana', 'Ana Ventoinha', 'F', 1901), summary('p-tó', 'Tó Ventoinha', 'M', 1904), summary('p-rui', 'Rui Ventoinha', 'M', 1930)],
      total: 3,
    },
  });
  render(
    <I18nProvider initial="pt">
      <MemoryRouter initialEntries={['/']}>
        <GlobalSearch />
        <Routes>
          <Route path="/" element={<p>início</p>} />
          <Route path="/people/:id" element={<Person />} />
          <Route path="/pessoas" element={<p>lista</p>} />
        </Routes>
      </MemoryRouter>
    </I18nProvider>,
  );
  return calls;
}

describe('GlobalSearch', () => {
  it('moves through results with the arrow keys and opens one with Enter', async () => {
    const calls = setup();
    const box = screen.getByRole('combobox', { name: 'Procurar pessoas' });
    await userEvent.type(box, 'vent');
    const options = await screen.findAllByRole('option');
    expect(options).toHaveLength(3);
    expect(calls[0].url).toBe('/api/people?q=vent&limit=8&offset=0');

    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    expect(options[1]).toHaveAttribute('aria-selected', 'true');
    expect(box).toHaveAttribute('aria-activedescendant', options[1].id);
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');
    // Wraps from the first option to the last.
    expect(options[2]).toHaveAttribute('aria-selected', 'true');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}');
    expect(await screen.findByText('ficha p-tó')).toBeInTheDocument();
    expect(box).toHaveValue('');
  });

  it('opens the first result on Enter and closes on Escape', async () => {
    setup();
    const box = screen.getByRole('combobox');
    await userEvent.type(box, 'ana');
    await screen.findAllByRole('option');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('listbox')).toBeNull());
    expect(box).toHaveAttribute('aria-expanded', 'false');
    await userEvent.keyboard('{Enter}');
    expect(await screen.findByText('ficha p-ana')).toBeInTheDocument();
  });
});
