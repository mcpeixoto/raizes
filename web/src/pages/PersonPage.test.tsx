import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { PersonPage } from './PersonPage';
import { ana, mockFetch } from '../test/fixtures';
import { renderAt } from '../test/render';

describe('PersonPage', () => {
  it('renders a person with family links and a date-sorted timeline', async () => {
    mockFetch({ 'GET /api/people/p-ana': ana });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Ana Lúcia Ventoinha' })).toBeInTheDocument();
    expect(screen.getByText('3 FEB 1901, Vila Inventada')).toBeInTheDocument();

    const parents = screen.getByTestId('parents');
    expect(within(parents).getByRole('link', { name: /Joaquim Ventoinha/ })).toHaveAttribute('href', '/people/p-joaquim');
    expect(within(parents).getByRole('link', { name: /Rosa Abrunho/ })).toHaveAttribute('href', '/people/p-rosa');

    const children = screen.getByTestId('children');
    expect(within(children).getByRole('link', { name: /Zeca Carriço/ })).toHaveAttribute('href', '/people/p-zeca');
    expect(within(children).getByRole('link', { name: /Mila Carriço/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Bento Carriço/ })).toBeInTheDocument();
    expect(screen.getByText(/meio-irmão/)).toBeInTheDocument();

    const items = within(screen.getByTestId('timeline')).getAllByRole('listitem').map((li) => li.textContent ?? '');
    expect(items[0]).toContain('Nascimento');
    expect(items[1]).toContain('Emigração');
    expect(items[2]).toContain('Óbito');
    expect(items[3]).toContain('Lugar Sem Data');
  });

  it('renders the bio as sanitised markdown', async () => {
    mockFetch({ 'GET /api/people/p-ana': ana });
    const { container } = renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    await screen.findByRole('heading', { level: 1 });
    expect(container.querySelector('.prose strong')?.textContent).toBe('vestidos');
    expect(container.querySelector('.prose script')).toBeNull();
  });

  it('shows an initials avatar when there is no photo', async () => {
    mockFetch({ 'GET /api/people/p-ana': ana });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    const avatar = await screen.findByRole('img', { name: 'Ana Lúcia Ventoinha' });
    expect(avatar).toHaveTextContent('AV');
    expect(avatar).toHaveClass('avatar-F');
  });

  it('cycles a research task status', async () => {
    const calls = mockFetch({ 'GET /api/people/p-ana': ana, 'PATCH /api/tasks/t-1': { ...ana.tasks[0], status: 'doing' } });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Mudar estado de "Encontrar registo de baptismo"' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')!.body).toEqual({ status: 'doing' });
  });

  it('adds a father by creating a person then linking them', async () => {
    const calls = mockFetch({
      'GET /api/people/p-ana': ana,
      'POST /api/people': { ...ana.person, id: 'p-novo', given_names: 'Novo' },
      'POST /api/relationships': {},
    });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />);
    await userEvent.click(await screen.findByRole('button', { name: '+ Pai' }));
    await userEvent.type(screen.getAllByLabelText('Nomes próprios')[0], 'Novo');
    await userEvent.click(screen.getByRole('button', { name: 'Guardar' }));
    await waitFor(() => expect(calls.some((c) => c.url === '/api/relationships')).toBe(true));
    const created = calls.find((c) => c.method === 'POST' && c.url === '/api/people')!;
    expect(created.body).toMatchObject({ given_names: 'Novo', surname: 'Ventoinha', sex: 'M' });
    expect(calls.find((c) => c.url === '/api/relationships')!.body).toEqual({ person_id: 'p-ana', relative_id: 'p-novo', type: 'parent' });
  });

  it('hides edit controls from viewers', async () => {
    mockFetch({ 'GET /api/people/p-ana': ana });
    renderAt('/people/p-ana', '/people/:id', <PersonPage />, {
      user: { id: 'u2', email: 'v@exemplo.test', name: null, role: 'viewer', created_at: '' },
    });
    await screen.findByRole('heading', { level: 1 });
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
    expect(screen.queryByRole('button', { name: '+ Pai' })).toBeNull();
  });
});
