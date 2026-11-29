import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { TaskWithPerson } from '../api/types';
import { TasksPage } from './TasksPage';
import { mockFetch, summary } from '../test/fixtures';
import { renderAt } from '../test/render';

const ts = '2026-01-01T00:00:00.000Z';
const task = (id: string, title: string, status: TaskWithPerson['status'], person = summary('p-ana', 'Ana Lúcia Ventoinha', 'F', 1901)): TaskWithPerson => ({
  id, person_id: person?.id ?? null, title, status, notes: null, created_at: ts, updated_at: ts, person,
});

const all = [
  task('t-1', 'Encontrar registo de baptismo', 'open'),
  task('t-2', 'Conflito: data de nascimento 1901 vs 1902', 'open', summary('p-zeca', 'Zeca Carriço', 'M', 1927)),
  task('t-3', 'Ver recenseamento de 1911', 'done'),
];

afterEach(() => vi.restoreAllMocks());

describe('TasksPage', () => {
  it('filters by status on the server and highlights conflicts', async () => {
    const calls = mockFetch({
      'GET /api/tasks': (url: string) => {
        const status = new URL(url, 'http://x').searchParams.get('status');
        return { items: status ? all.filter((t) => t.status === status) : all };
      },
    });
    renderAt('/tarefas', '/tarefas', <TasksPage />);
    expect(await screen.findByText('Encontrar registo de baptismo')).toBeInTheDocument();
    expect(calls[0].url).toBe('/api/tasks?status=open');
    expect(screen.queryByText('Ver recenseamento de 1911')).toBeNull();

    const conflictRow = screen.getByText(/^Conflito: data/).closest('li')!;
    expect(conflictRow).toHaveClass('task-conflict');
    expect(within(conflictRow).getByRole('link', { name: /Zeca Carriço/ })).toHaveAttribute('href', '/people/p-zeca');
    expect(screen.getByText('Encontrar registo de baptismo').closest('li')).not.toHaveClass('task-conflict');

    await userEvent.click(screen.getByRole('button', { name: 'Feita' }));
    expect(await screen.findByText('Ver recenseamento de 1911')).toBeInTheDocument();
    expect(screen.queryByText('Encontrar registo de baptismo')).toBeNull();
    expect(calls.at(-1)!.url).toBe('/api/tasks?status=done');

    await userEvent.click(screen.getByRole('button', { name: 'Todas' }));
    await waitFor(() => expect(screen.getAllByTestId('task-row')).toHaveLength(3));
    expect(calls.at(-1)!.url).toBe('/api/tasks');
  });

  it('cycles a status and deletes a task', async () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    const calls = mockFetch({
      'GET /api/tasks': { items: all.slice(0, 2) },
      'PATCH /api/tasks/t-1': { ...all[0], status: 'doing' },
      'DELETE /api/tasks/t-2': { ok: true },
    });
    renderAt('/tarefas', '/tarefas', <TasksPage />);
    await userEvent.click(await screen.findByRole('button', { name: 'Mudar estado de "Encontrar registo de baptismo"' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'PATCH')).toBe(true));
    expect(calls.find((c) => c.method === 'PATCH')).toMatchObject({ url: '/api/tasks/t-1', body: { status: 'doing' } });

    await userEvent.click(screen.getByRole('button', { name: /^Apagar tarefa "Conflito/ }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.url === '/api/tasks/t-2')).toBe(true));
  });

  it('is read-only for viewers', async () => {
    mockFetch({ 'GET /api/tasks': { items: all } });
    renderAt('/tarefas', '/tarefas', <TasksPage />, { user: { id: 'u2', email: 'v@exemplo.test', name: null, role: 'viewer', created_at: '' } });
    expect(await screen.findByRole('button', { name: 'Mudar estado de "Encontrar registo de baptismo"' })).toBeDisabled();
    expect(screen.queryByRole('button', { name: /^Apagar tarefa/ })).toBeNull();
  });
});
