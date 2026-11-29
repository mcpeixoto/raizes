import { describe, expect, it } from 'vitest';
import { cardInnerHtml, toChartData } from './treeData';
import { summary } from '../test/fixtures';

function card(p: ReturnType<typeof summary>, opts: Parameters<typeof cardInnerHtml>[1] = {}) {
  const [d] = toChartData({ root_id: p.id, people: [p], families: [] });
  const el = document.createElement('div');
  el.innerHTML = cardInnerHtml(d, opts);
  return el;
}

describe('tree cards', () => {
  it('show the photo thumbnail when there is one', () => {
    const el = card({ ...summary('a', 'Ana Ventoinha', 'F', 1901), death_year: 1980, photo_url: '/media/ana.jpg' });
    expect(el.querySelector('img.tcard-photo')).toHaveAttribute('src', '/media/ana.jpg');
    expect(el.querySelector('.tcard-initials')).toBeNull();
    expect(el.querySelector('.tcard-name')).toHaveTextContent('Ana Ventoinha');
    expect(el.querySelector('.tcard-years')).toHaveTextContent('1901–1980');
    expect(el.querySelector('.tcard')).toHaveClass('tcard-F');
  });

  it('fall back to initials on the sex tint', () => {
    const el = card(summary('b', 'Bento Carriço', 'M'));
    expect(el.querySelector('img')).toBeNull();
    const initials = el.querySelector('.tcard-initials')!;
    expect(initials).toHaveTextContent('BC');
    expect(initials).toHaveClass('avatar-M');
    expect(el.querySelector('.tcard-years')).toBeNull();
  });

  it('mark the home person and escape names', () => {
    const me = card(summary('me', 'Zé <b>Ventoinha</b>', 'U'), { homeId: 'me', meLabel: 'eu' });
    expect(me.querySelector('.tcard-me')).toHaveTextContent('eu');
    expect(me.querySelector('b')).toBeNull();
    expect(me.querySelector('.tcard-name')).toHaveTextContent('Zé <b>Ventoinha</b>');
    expect(card(summary('x', 'Outra Pessoa', 'F'), { homeId: 'me' }).querySelector('.tcard-me')).toBeNull();
  });
});
