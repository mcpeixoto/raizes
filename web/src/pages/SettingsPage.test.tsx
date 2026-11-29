import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { SettingsPage, mcpSnippet } from './SettingsPage';
import { mockFetch } from '../test/fixtures';
import { renderAt } from '../test/render';

describe('SettingsPage tokens', () => {
  it('shows a new token once, with the MCP snippet, and not after closing', async () => {
    let tokens: { id: string; name: string; created_at: string; last_used_at: null }[] = [];
    mockFetch({
      'GET /api/tokens': () => tokens,
      'POST /api/tokens': () => {
        tokens = [{ id: 'k1', name: 'Claude', created_at: '2026-01-01T00:00:00Z', last_used_at: null }];
        return { id: 'k1', name: 'Claude', token: 'rz_secret_123' };
      },
      'GET /api/users': [],
    });
    renderAt('/settings', '/settings', <SettingsPage />);
    await userEvent.type(screen.getByLabelText('Nome da chave'), 'Claude');
    await userEvent.click(screen.getByRole('button', { name: 'Criar chave' }));

    expect(await screen.findByTestId('new-token')).toHaveTextContent('rz_secret_123');
    expect(screen.getByText('Copie a chave agora. Não voltará a ser mostrada.')).toBeInTheDocument();
    const snippet = JSON.parse(screen.getByTestId('mcp-snippet').textContent!);
    expect(snippet.mcpServers.raizes).toEqual({
      type: 'http',
      url: `${window.location.origin}/mcp`,
      headers: { Authorization: 'Bearer rz_secret_123' },
    });
    await waitFor(() => expect(screen.getByText('Claude')).toBeInTheDocument());

    await userEvent.click(screen.getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByText(/rz_secret_123/)).toBeNull();
  });

  it('builds the snippet for an origin', () => {
    expect(JSON.parse(mcpSnippet('https://arvore.exemplo.test', 'abc'))).toEqual({
      mcpServers: { raizes: { type: 'http', url: 'https://arvore.exemplo.test/mcp', headers: { Authorization: 'Bearer abc' } } },
    });
  });
});
