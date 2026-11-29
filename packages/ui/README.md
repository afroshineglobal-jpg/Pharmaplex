# @pharmaplex/ui

Shared React UI for the admin app and the portal: Shadcn components on
Tailwind, composites (DataTable, MoneyInput, PhoneInput, BarcodeInput,
QrScanner, FileDropzone, SignatureDialog, StatusBadge), the Tailwind preset and
shared hooks.

May depend on React, Tailwind and Shadcn only. Never on the API, `db` or
`platform`.

## Using it (P0 step 7)

```css
/* the app's index.css */
@import 'tailwindcss';
@import '@pharmaplex/ui/styles.css';
@source '../../../packages/ui/src';
```

```tsx
import { Button, Card, CardContent, CardHeader, CardTitle } from '@pharmaplex/ui';
```

Components follow Shadcn's new-york style and are copied in by hand (the Shadcn
CLI cannot write into a workspace package); `components.json` records the
settings. `styles.css` defines theme variables only, with no global element
styles, so existing pages look the same. Apps consume the TypeScript source
directly through a Vite alias; there is no build step.
