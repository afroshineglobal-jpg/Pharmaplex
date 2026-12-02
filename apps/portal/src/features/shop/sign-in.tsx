import type { OtpRequested, ShopSession } from '@pharmaplex/contracts';
import { Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label } from '@pharmaplex/ui';
import { type FormEvent, useState } from 'react';
import { errorText } from './parts';
import { saveSession, shopApi, shopPath } from './shop-api';

/** Phone, then the 6-digit code; a new phone number also gives a name. */
export function SignIn({ lead = 'We send a code to your phone. No password needed.' }: { lead?: string }) {
  const [phone, setPhone] = useState('');
  const [challenge, setChallenge] = useState<OtpRequested | null>(null);
  const [code, setCode] = useState('');
  const [needsName, setNeedsName] = useState(false);
  const [name, setName] = useState({ firstName: '', lastName: '', email: '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (work: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const ask = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      setChallenge((await shopApi.post<OtpRequested>(shopPath('/sign-in'), { phone })).data);
      setCode('');
      setNeedsName(false);
    });
  };

  const verify = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      const res = await shopApi.post<ShopSession | { needsName: true }>(shopPath('/verify'), {
        challengeId: challenge!.challengeId,
        code,
        ...(needsName ? { firstName: name.firstName, lastName: name.lastName, email: name.email } : {}),
      });
      if ('needsName' in res.data) setNeedsName(true);
      else saveSession(res.data);
    });
  };

  return (
    <Card className="mx-auto max-w-md">
      <CardHeader>
        <CardTitle>Sign in</CardTitle>
        <CardDescription>{lead}</CardDescription>
      </CardHeader>
      <CardContent>
        {!challenge ? (
          <form className="space-y-3" onSubmit={ask}>
            <div className="space-y-1.5">
              <Label htmlFor="phone">Mobile number</Label>
              <Input
                id="phone"
                inputMode="tel"
                placeholder="0803 123 4567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <Button type="submit" className="w-full" disabled={busy || phone.trim().length < 7}>
              Send me a code
            </Button>
          </form>
        ) : (
          <form className="space-y-3" onSubmit={verify}>
            <p className="text-sm text-muted-foreground">
              We sent a code to {phone}.{' '}
              <button type="button" className="underline" onClick={() => setChallenge(null)}>
                Change number
              </button>
            </p>
            {challenge.devCode && (
              <p className="rounded-md bg-amber-50 p-2 text-sm text-amber-900">
                Demo: no SMS gateway is connected yet, so your code is <strong>{challenge.devCode}</strong>.
              </p>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="code">6-digit code</Label>
              <Input
                id="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                value={code}
                onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))}
              />
            </div>
            {needsName && (
              <div className="space-y-3 rounded-md border border-border p-3">
                <p className="text-sm font-medium">Welcome! Tell us your name.</p>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    placeholder="First name"
                    value={name.firstName}
                    onChange={(e) => setName({ ...name, firstName: e.target.value })}
                  />
                  <Input
                    placeholder="Last name"
                    value={name.lastName}
                    onChange={(e) => setName({ ...name, lastName: e.target.value })}
                  />
                </div>
                <Input
                  type="email"
                  placeholder="Email (for card payment receipts)"
                  value={name.email}
                  onChange={(e) => setName({ ...name, email: e.target.value })}
                />
              </div>
            )}
            <Button
              type="submit"
              className="w-full"
              disabled={busy || code.length !== 6 || (needsName && !name.firstName.trim())}
            >
              {needsName ? 'Create my account' : 'Sign in'}
            </Button>
          </form>
        )}
        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
      </CardContent>
    </Card>
  );
}
