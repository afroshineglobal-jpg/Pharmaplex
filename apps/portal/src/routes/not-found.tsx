import { Button } from '@pharmaplex/ui';
import { Link } from '@tanstack/react-router';
import { PageHeader } from './placeholder';

export function NotFoundPage() {
  return (
    <div className="space-y-4">
      <PageHeader title="Page not found" lead="The page you were looking for is not here." />
      <Button asChild>
        <Link to="/">Go to the home page</Link>
      </Button>
    </div>
  );
}
