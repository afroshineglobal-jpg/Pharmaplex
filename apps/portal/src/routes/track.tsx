import { Button, Input, Label } from '@pharmaplex/ui';
import { ComingSoon, PageHeader } from './placeholder';

export function TrackPage() {
  return (
    <div className="max-w-md space-y-6">
      <PageHeader title="Track an order" lead="Enter the order number from your text message or email." />
      <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
        <div className="space-y-1.5">
          <Label htmlFor="order">Order number</Label>
          <Input id="order" placeholder="ORD-000123" disabled />
        </div>
        <Button type="submit" disabled className="w-full">
          Track
        </Button>
      </form>
      <ComingSoon title="Live tracking" phase="Delivery phase">
        Picking, dispatch and the courier on the way, with an arrival estimate.
      </ComingSoon>
    </div>
  );
}
