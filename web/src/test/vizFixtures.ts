import type { TreeData } from '../api/types';
import { summary } from './fixtures';

// Invented people only.
export const fanTree: TreeData = {
  root_id: 'p-root',
  people: [
    summary('p-root', 'Inês Marmelo', 'F', 1990),
    summary('p-dad', 'Rui Marmelo', 'M', 1960),
    summary('p-mum', 'Clara Pinhão', 'F', 1962),
    summary('p-gf', 'Abílio Marmelo', 'M', 1930),
    summary('p-gm', 'Dores Quintal', 'F', 1933),
    summary('p-mgm', 'Benedita Pinhão', 'F', 1935),
    summary('p-spouse', 'Tiago Serrado', 'M', 1989),
  ],
  families: [
    // Mother stored as partner 1: the fan must still put her in the mother's slot.
    { id: 'f-parents', partner1_id: 'p-mum', partner2_id: 'p-dad', children: ['p-root'] },
    { id: 'f-paternal', partner1_id: 'p-gf', partner2_id: 'p-gm', children: ['p-dad'] },
    { id: 'f-maternal', partner1_id: null, partner2_id: 'p-mgm', children: ['p-mum'] },
    { id: 'f-own', partner1_id: 'p-root', partner2_id: 'p-spouse', children: [] },
  ],
};
