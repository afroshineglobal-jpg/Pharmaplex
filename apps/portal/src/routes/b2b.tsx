import { ComingSoon, PageHeader } from './placeholder';

export function B2bPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="For hospitals, clinics and pharmacies"
        lead="Order in bulk at your agreed prices, on account, with delivery to every site."
      />
      <ComingSoon title="Business accounts" phase="Commerce phase">
        Price groups, credit limits and postpaid accounts, several delivery addresses, and reordering from past orders.
        Supply of controlled medicines needs a verified licence on file and is handled by the pharmacy, not online.
      </ComingSoon>
    </div>
  );
}
