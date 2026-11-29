import { screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PersonDetail, Source } from '../api/types';
import { ana, mockFetch } from '../test/fixtures';
import { renderAt } from '../test/render';
import { PrintPersonPage } from './PrintPersonPage';

// Invented people only.
const source: Source = { id: 's-1', title: 'Livro de Baptismos Inventado', author: 'Paróquia Fictícia', publication: null, repository: 'Arquivo Imaginário', url: null, notes: null, created_at: '2026-01-01T00:00:00Z' };
const detail: PersonDetail = {
  ...ana,
  citations: [{ id: 'c-1', source_id: 's-1', person_id: 'p-ana', family_id: null, event_id: null, page: 'fl. 12', quality: 2, text: null, created_at: '2026-01-01T00:00:00Z', source }],
};

afterEach(() => vi.restoreAllMocks());

describe('PrintPersonPage', () => {
  it('renders every section of the sheet', async () => {
    mockFetch({ 'GET /api/people/p-ana': detail });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderAt('/people/p-ana/imprimir', '/people/:id/imprimir', <PrintPersonPage />);
    const sheet = await screen.findByTestId('print-sheet');
    expect(within(sheet).getByRole('heading', { level: 1, name: 'Ana Lúcia Ventoinha' })).toBeInTheDocument();
    expect(within(sheet).getByText('1901–1980')).toBeInTheDocument();
    for (const h of ['Dados', 'Família', 'Cronologia', 'Biografia', 'Fontes']) {
      expect(within(sheet).getByRole('heading', { level: 2, name: h })).toBeInTheDocument();
    }
    expect(within(sheet).getByText('3 FEB 1901, Vila Inventada')).toBeInTheDocument();
    expect(within(sheet).getByText('Joaquim Ventoinha (1870–); Rosa Abrunho (1875–)')).toBeInTheDocument();
    expect(within(sheet).getByText(/Bento Carriço \(1898–\)/)).toBeInTheDocument();
    expect(within(sheet).getByText(/Zeca Carriço \(1927–\); Mila Carriço \(1930–\)/)).toBeInTheDocument();
    // Timeline in date order.
    const rows = within(sheet).getAllByRole('row').map((r) => r.querySelector('th')?.textContent);
    expect(rows).toEqual(['3 FEB 1901', '1950', 'ABT 1980', '—']);
    // Bio is sanitised markdown.
    expect(within(sheet).getByText('vestidos').tagName).toBe('STRONG');
    expect(sheet.querySelector('script')).toBeNull();
    expect(within(sheet).getByText('Livro de Baptismos Inventado')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Voltar à ficha/ })).toHaveAttribute('href', '/people/p-ana');
    await new Promise((r) => setTimeout(r, 500));
    expect(print).not.toHaveBeenCalled();
  });

  it('opens the print dialog only with ?auto=1', async () => {
    mockFetch({ 'GET /api/people/p-ana': detail });
    const print = vi.spyOn(window, 'print').mockImplementation(() => {});
    renderAt('/people/p-ana/imprimir?auto=1', '/people/:id/imprimir', <PrintPersonPage />);
    await screen.findByTestId('print-sheet');
    await waitFor(() => expect(print).toHaveBeenCalledTimes(1), { timeout: 2000 });
  });
});
