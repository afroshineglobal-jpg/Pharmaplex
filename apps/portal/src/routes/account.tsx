import { Button, Input, Label } from '@pharmaplex/ui';
import { ComingSoon, PageHeader } from './placeholder';

export function AccountPage() {
  return (
    <div className="max-w-md space-y-6">
      <PageHeader title="Sign in" lead="Use your phone number. We send you a one-time code." />
      <form className="space-y-3" onSubmit={(e) => e.preventDefault()}>
        <div className="space-y-1.5">
          <Label htmlFor="phone">Phone number</Label>
          <Input id="phone" type="tel" inputMode="tel" placeholder="0803 123 4567" disabled />
        </div>
        <Button type="submit" disabled className="w-full">
          Send code
        </Button>
      </form>
      <ComingSoon title="Customer accounts" phase="P1 Identity">
        Phone sign-in with a one-time code, saved addresses, prescriptions on file and order history.
      </ComingSoon>
    </div>
  );
}
