import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { KinshipPicker } from './KinshipPicker';
import { mockFetch, summary } from '../test/fixtures';
import { renderAt } from '../test/render';

describe('KinshipPicker', () => {
  it('shows the Portuguese label and the path', async () => {
    const calls = mockFetch({
      'GET /api/people': { items: [summary('p-zeca', 'Zeca Carriço', 'M', 1927)], total: 1 },
      'GET /api/kinship': {
        kind: 'blood',
        path: ['p-ana', 'p-joaquim', 'p-zeca'],
        common_ancestors: ['p-joaquim'],
        generations: [1, 2],
        label_pt: 'sobrinho',
        label_en: 'nephew',
      },
      'GET /api/people/p-joaquim': { person: { given_names: 'Joaquim', surname: 'Ventoinha' } },
    });
    renderAt('/x', '/x', <KinshipPicker personId="p-ana" personName="Ana Ventoinha" known={{}} />);
    await userEvent.type(screen.getByLabelText('Escolha outra pessoa'), 'Zeca');
    await userEvent.click(await screen.findByRole('option', { name: /Zeca Carriço/ }));

    expect(await screen.findByText('Zeca Carriço é sobrinho de Ana Ventoinha.')).toBeInTheDocument();
    expect(calls.some((c) => c.url === '/api/kinship?a=p-ana&b=p-zeca')).toBe(true);
    const path = screen.getByRole('list', { name: 'Caminho' });
    expect(await screen.findByRole('link', { name: 'Joaquim Ventoinha' })).toHaveAttribute('href', '/people/p-joaquim');
    expect(path.querySelectorAll('li')).toHaveLength(3);
  });

  it('uses the English label when the language is English', async () => {
    mockFetch({
      'GET /api/people': { items: [summary('p-b', 'Bento Carriço', 'M')], total: 1 },
      'GET /api/kinship': { kind: 'spouse', path: ['p-ana', 'p-b'], common_ancestors: [], generations: null, label_pt: 'marido', label_en: 'husband' },
    });
    renderAt('/x', '/x', <KinshipPicker personId="p-ana" personName="Ana" known={{}} />, { lang: 'en' });
    await userEvent.type(screen.getByLabelText('Pick another person'), 'Ben');
    await userEvent.click(await screen.findByRole('option', { name: /Bento/ }));
    expect(await screen.findByText('Bento Carriço is the husband of Ana.')).toBeInTheDocument();
  });
});
