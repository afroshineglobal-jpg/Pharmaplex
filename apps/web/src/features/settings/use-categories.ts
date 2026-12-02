import { categoryDtoSchema } from '@pharmaplex/contracts';
import { useEffect, useState } from 'react';
import { v1 } from '../../app/api';

/** The managed category names, for product forms (Settings → Categories). */
export function useCategoryNames(): string[] {
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    v1.get('/categories', { schema: categoryDtoSchema.array() })
      .then((r) => setNames(r.data.map((c) => c.name)))
      .catch(() => setNames([]));
  }, []);
  return names;
}
