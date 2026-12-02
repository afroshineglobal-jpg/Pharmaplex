import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Skeleton,
} from '@pharmaplex/ui';
import { Check, Pencil, Plus, Trash2, X } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { SaveError, SettingsHeader } from './parts';
import { useCategories, useCategoryActions } from './use-identity';

/** Settings → Categories: the list products are filed under. Renaming to an existing name merges the two. */
export function CategoriesPage() {
  const categories = useCategories();
  const actions = useCategoryActions();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<{ from: string; to: string } | null>(null);
  const error = actions.create.error ?? actions.rename.error ?? actions.remove.error;

  const add = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim().length >= 2) actions.create.mutate(name.trim(), { onSuccess: () => setName('') });
  };
  const exists = (n: string) => categories.data?.some((c) => c.name.toLowerCase() === n.trim().toLowerCase());

  return (
    <>
      <SettingsHeader title="Settings" lead="Set up your company, its outlets and warehouses, and who can do what." />
      <Card className="max-w-3xl">
        <CardHeader>
          <CardTitle>Product categories</CardTitle>
          <CardDescription>
            Used when adding products and in reports. Rename a category to an existing name to merge them; its products
            move across.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <form className="flex gap-2" onSubmit={add}>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="New category, for example Baby care"
              aria-label="New category"
            />
            <Button type="submit" disabled={actions.create.isPending || name.trim().length < 2}>
              <Plus /> Add
            </Button>
          </form>
          <SaveError error={error} />
          {categories.isPending ? (
            <Skeleton className="h-60 w-full" />
          ) : (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {categories.data?.map((c) => (
                <li key={c.name} className="flex items-center gap-3 px-3 py-2">
                  {editing?.from === c.name ? (
                    <form
                      className="flex flex-1 items-center gap-2"
                      onSubmit={(e) => {
                        e.preventDefault();
                        actions.rename.mutate(editing, { onSuccess: () => setEditing(null) });
                      }}
                    >
                      <Input
                        autoFocus
                        value={editing.to}
                        onChange={(e) => setEditing({ ...editing, to: e.target.value })}
                        aria-label={`New name for ${c.name}`}
                      />
                      {editing.to.trim() !== c.name && exists(editing.to) && <Badge variant="secondary">Merges</Badge>}
                      <Button type="submit" size="icon" variant="ghost" aria-label="Save">
                        <Check />
                      </Button>
                      <Button
                        type="button"
                        size="icon"
                        variant="ghost"
                        aria-label="Cancel"
                        onClick={() => setEditing(null)}
                      >
                        <X />
                      </Button>
                    </form>
                  ) : (
                    <>
                      <span className="flex-1 font-medium">{c.name}</span>
                      <span className="text-sm text-muted-foreground">
                        {c.productCount} product{c.productCount === 1 ? '' : 's'}
                      </span>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Rename ${c.name}`}
                        onClick={() => setEditing({ from: c.name, to: c.name })}
                      >
                        <Pencil />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        aria-label={`Delete ${c.name}`}
                        disabled={c.productCount > 0}
                        title={c.productCount > 0 ? 'Merge it into another category instead' : undefined}
                        onClick={() => actions.remove.mutate(c.name)}
                      >
                        <Trash2 />
                      </Button>
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </>
  );
}
