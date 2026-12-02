import type { IntegrationChannel, ProviderAccountDto, ProviderInfo, SaveProviderAccount } from '@pharmaplex/contracts';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Label,
  Skeleton,
} from '@pharmaplex/ui';
import { Copy, Plug, Plus } from 'lucide-react';
import { type FormEvent, useState } from 'react';
import { useSession } from '../../app/session';
import { SaveError, selectClass, SettingsHeader } from './parts';
import {
  useIntegrations,
  useMessages,
  useRemoveIntegration,
  useSaveIntegration,
  useTestIntegration,
} from './use-integrations';

const textareaClass = 'w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-xs shadow-xs';

/**
 * Settings → Integrations (ADR 0014): connect SMS and payment gateways. Each
 * provider is a plug-in that lists its own fields, so this form is drawn from
 * the list the API sends. "Any HTTP API" connects a provider with no plug-in.
 */
export function IntegrationsPage() {
  const q = useIntegrations();
  const [editing, setEditing] = useState<{ channel: IntegrationChannel; account: ProviderAccountDto | null } | null>(
    null,
  );
  return (
    <>
      <SettingsHeader title="Settings" lead="Set up your company, its outlets and warehouses, and who can do what." />
      {!q.data ? (
        <Skeleton className="h-60 w-full" />
      ) : (
        <div className="space-y-6">
          {(['SMS', 'PAYMENT'] as const).map((channel) => (
            <ChannelCard
              key={channel}
              channel={channel}
              providers={q.data.providers.filter((p) => p.channel === channel)}
              accounts={q.data.accounts.filter((a) => a.channel === channel)}
              onAdd={() => setEditing({ channel, account: null })}
              onEdit={(account) => setEditing({ channel, account })}
            />
          ))}
          {editing && (
            <AccountForm
              key={editing.account?.id ?? `new-${editing.channel}`}
              channel={editing.channel}
              account={editing.account}
              providers={q.data.providers.filter((p) => p.channel === editing.channel)}
              onDone={() => setEditing(null)}
            />
          )}
          <MessageLog />
        </div>
      )}
    </>
  );
}

function ChannelCard({
  channel,
  providers,
  accounts,
  onAdd,
  onEdit,
}: {
  channel: IntegrationChannel;
  providers: ProviderInfo[];
  accounts: ProviderAccountDto[];
  onAdd: () => void;
  onEdit: (a: ProviderAccountDto) => void;
}) {
  const sms = channel === 'SMS';
  return (
    <Card>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div className="space-y-1.5">
          <CardTitle>{sms ? 'SMS gateways' : 'Online payment gateways'}</CardTitle>
          <CardDescription>
            {sms
              ? 'Sign-in codes and order messages go out through the first active gateway; if it fails, the next one is tried.'
              : 'Shoppers pay on the gateway’s own page; card details never reach PharmaPlex. A payment counts only once the gateway confirms it.'}{' '}
            Available: {providers.map((p) => p.label).join(', ')}.
          </CardDescription>
        </div>
        <Button onClick={onAdd}>
          <Plus className="size-4" /> Add
        </Button>
      </CardHeader>
      <CardContent>
        {accounts.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {sms
              ? 'None yet. Until one is added, codes are not sent (the demo shows them on screen).'
              : 'None yet. The online shop cannot take payments until one is added.'}
          </p>
        ) : (
          <ul className="divide-y divide-border rounded-lg border border-border">
            {accounts.map((a) => (
              <AccountRow key={a.id} account={a} onEdit={() => onEdit(a)} />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function AccountRow({ account: a, onEdit }: { account: ProviderAccountDto; onEdit: () => void }) {
  const session = useSession();
  const test = useTestIntegration();
  const remove = useRemoveIntegration();
  const [to, setTo] = useState('');
  const webhook = a.webhookPath ? `${window.location.origin}${a.webhookPath}` : null;
  const runTest = () =>
    test.mutate(
      { account: a, to, email: session.data?.email.includes('@') ? session.data.email : 'test@example.com' },
      { onSuccess: (r) => r.checkoutUrl && window.open(r.checkoutUrl, '_blank', 'noopener') },
    );
  return (
    <li className="space-y-2 p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Plug className="size-4 text-muted-foreground" />
        <span className="font-medium">{a.displayName}</span>
        <span className="text-sm text-muted-foreground">{a.providerLabel}</span>
        <Badge variant={a.mode === 'LIVE' ? 'default' : 'secondary'}>{a.mode === 'LIVE' ? 'Live' : 'Test'}</Badge>
        {!a.active && <Badge variant="outline">Off</Badge>}
        <span className="text-xs text-muted-foreground">order {a.priority}</span>
        <div className="ml-auto flex gap-2">
          <Button size="sm" variant="outline" onClick={onEdit}>
            Edit
          </Button>
          {a.active && (
            <Button size="sm" variant="ghost" disabled={remove.isPending} onClick={() => remove.mutate(a)}>
              Switch off
            </Button>
          )}
        </div>
      </div>
      {webhook && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-muted-foreground">Webhook URL for the gateway’s dashboard:</span>
          <code className="rounded bg-muted px-1.5 py-0.5">{webhook}</code>
          <button
            type="button"
            className="text-muted-foreground hover:text-foreground"
            aria-label="Copy webhook URL"
            onClick={() => void navigator.clipboard?.writeText(webhook)}
          >
            <Copy className="size-3.5" />
          </button>
        </div>
      )}
      {a.active && (
        <div className="flex flex-wrap items-center gap-2">
          {a.channel === 'SMS' && (
            <Input
              className="h-8 w-48"
              placeholder="Phone for a test"
              value={to}
              onChange={(e) => setTo(e.target.value)}
            />
          )}
          <Button
            size="sm"
            variant="outline"
            className="h-8"
            disabled={test.isPending || (a.channel === 'SMS' && to.trim().length < 7)}
            onClick={runTest}
          >
            {a.channel === 'SMS' ? 'Send test SMS' : 'Try a 1.00 test payment'}
          </Button>
          {test.data && (
            <span className={test.data.ok ? 'text-sm text-emerald-700' : 'text-sm text-destructive'}>
              {test.data.message}
            </span>
          )}
          <SaveError error={test.error ?? remove.error} />
        </div>
      )}
    </li>
  );
}

function AccountForm({
  channel,
  account,
  providers,
  onDone,
}: {
  channel: IntegrationChannel;
  account: ProviderAccountDto | null;
  providers: ProviderInfo[];
  onDone: () => void;
}) {
  const save = useSaveIntegration();
  const [provider, setProvider] = useState(account?.provider ?? providers[0]!.code);
  const info = providers.find((p) => p.code === provider)!;
  const [name, setName] = useState(account?.displayName ?? info.label);
  const [mode, setMode] = useState<'TEST' | 'LIVE'>(account?.mode ?? 'TEST');
  const [priority, setPriority] = useState(account?.priority ?? 10);
  const [active, setActive] = useState(account?.active ?? true);
  const [values, setValues] = useState<Record<string, string>>(account?.settings ?? {});
  const [secrets, setSecrets] = useState<Record<string, string>>({});

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body: SaveProviderAccount = {
      channel,
      provider,
      displayName: name,
      mode,
      priority,
      active,
      settings: values,
      // Only typed secrets are sent; the rest keep their saved value.
      secrets: Object.fromEntries(Object.entries(secrets).filter(([, v]) => v !== '')),
    };
    save.mutate({ id: account?.id ?? null, body }, { onSuccess: onDone });
  };

  return (
    <Card className="border-primary/40">
      <CardHeader>
        <CardTitle>
          {account ? `Edit ${account.displayName}` : channel === 'SMS' ? 'Add an SMS gateway' : 'Add a payment gateway'}
        </CardTitle>
        <CardDescription>{info.description}</CardDescription>
      </CardHeader>
      <CardContent>
        <form className="space-y-4" onSubmit={submit}>
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-1.5">
              <Label htmlFor="provider">Provider</Label>
              <select
                id="provider"
                className={selectClass}
                value={provider}
                disabled={!!account}
                onChange={(e) => {
                  const next = providers.find((p) => p.code === e.target.value)!;
                  setProvider(next.code);
                  setName(next.label);
                  setValues({});
                  setSecrets({});
                }}
              >
                {providers.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="name">Name</Label>
              <Input id="name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="mode">Mode</Label>
              <select
                id="mode"
                className={selectClass}
                value={mode}
                onChange={(e) => setMode(e.target.value as 'TEST' | 'LIVE')}
              >
                <option value="TEST">Test</option>
                <option value="LIVE">Live</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="priority">Order (lower first)</Label>
              <Input
                id="priority"
                type="number"
                min={0}
                max={100}
                value={priority}
                onChange={(e) => setPriority(Number(e.target.value || 0))}
              />
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {info.fields.map((f) => {
              const id = `f-${f.key}`;
              const saved = f.secret && account?.secretsSet[f.key];
              return (
                <div key={f.key} className={f.multiline ? 'space-y-1.5 sm:col-span-2' : 'space-y-1.5'}>
                  <Label htmlFor={id}>
                    {f.label}
                    {f.required ? '' : ' (optional)'}
                  </Label>
                  {f.options ? (
                    <select
                      id={id}
                      className={selectClass}
                      value={values[f.key] ?? ''}
                      onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                    >
                      <option value="">Default</option>
                      {f.options.map((o) => (
                        <option key={o} value={o}>
                          {o}
                        </option>
                      ))}
                    </select>
                  ) : f.multiline ? (
                    <textarea
                      id={id}
                      rows={3}
                      className={textareaClass}
                      placeholder={f.placeholder}
                      value={values[f.key] ?? ''}
                      onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                    />
                  ) : f.secret ? (
                    <Input
                      id={id}
                      type="password"
                      autoComplete="off"
                      placeholder={saved ? 'Saved. Type to replace it' : f.placeholder}
                      value={secrets[f.key] ?? ''}
                      onChange={(e) => setSecrets({ ...secrets, [f.key]: e.target.value })}
                    />
                  ) : (
                    <Input
                      id={id}
                      placeholder={f.placeholder}
                      value={values[f.key] ?? ''}
                      onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}
                    />
                  )}
                  {f.help && <p className="text-xs text-muted-foreground">{f.help}</p>}
                </div>
              );
            })}
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} /> On
          </label>
          <p className="text-xs text-muted-foreground">
            Keys are encrypted before they are stored and are never shown again. Use test keys until you have tried a
            payment.
          </p>
          <SaveError error={save.error} />
          <div className="flex gap-2">
            <Button type="submit" disabled={save.isPending}>
              {save.isPending ? 'Saving…' : 'Save'}
            </Button>
            <Button type="button" variant="ghost" onClick={onDone}>
              Cancel
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

function MessageLog() {
  const q = useMessages();
  return (
    <Card>
      <CardHeader>
        <CardTitle>Recent messages</CardTitle>
        <CardDescription>The last messages sent, newest first. Sign-in codes are shown masked.</CardDescription>
      </CardHeader>
      <CardContent>
        {!q.data?.length ? (
          <p className="text-sm text-muted-foreground">No messages yet.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {q.data.slice(0, 20).map((m) => (
              <li key={m.id} className="flex flex-wrap gap-x-3">
                <span className="text-muted-foreground">{new Date(m.createdAt).toLocaleString()}</span>
                <span>{m.toAddress}</span>
                <Badge variant={m.status === 'SENT' ? 'secondary' : 'outline'}>
                  {m.status === 'SENT' ? 'Sent' : 'Failed'}
                </Badge>
                <span className="text-muted-foreground">{m.provider ?? 'no gateway'}</span>
                <span className="truncate">{m.error ?? m.bodyRendered}</span>
              </li>
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}
