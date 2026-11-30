import { Button, Card, CardContent, CardHeader, CardTitle } from '@pharmaplex/ui';
import { Link } from '@tanstack/react-router';
import { FileText, ShieldCheck, ShoppingBag, Truck } from 'lucide-react';

const POINTS = [
  {
    icon: ShieldCheck,
    title: 'Genuine medicines',
    text: 'Every product comes from a licensed PharmaPlex pharmacy, batch-tracked to its supplier.',
  },
  {
    icon: FileText,
    title: 'Prescriptions checked',
    text: 'Upload your prescription; a pharmacist checks it before anything is dispensed.',
  },
  {
    icon: Truck,
    title: 'Delivery or pick-up',
    text: 'Have it delivered, or collect it from the branch nearest to you.',
  },
];

export function HomePage() {
  return (
    <div className="space-y-10">
      <section className="rounded-2xl bg-gradient-to-br from-primary to-emerald-600 px-6 py-12 text-primary-foreground md:px-10">
        <h1 className="max-w-xl text-3xl font-bold tracking-tight md:text-4xl">Your pharmacy, a few taps away</h1>
        <p className="mt-3 max-w-xl text-primary-foreground/85">
          Order medicines and health products from PharmaPlex pharmacies near you, with a pharmacist behind every order.
        </p>
        <div className="mt-6 flex flex-wrap gap-3">
          <Button size="lg" variant="secondary" asChild>
            <Link to="/shop">
              <ShoppingBag /> Start shopping
            </Link>
          </Button>
          <Button
            size="lg"
            variant="outline"
            className="border-white/40 bg-transparent text-primary-foreground hover:bg-white/10"
            asChild
          >
            <Link to="/b2b">For hospitals and clinics</Link>
          </Button>
        </div>
      </section>

      <section className="grid gap-4 md:grid-cols-3">
        {POINTS.map((p) => (
          <Card key={p.title}>
            <CardHeader>
              <p.icon className="size-6 text-primary" aria-hidden />
              <CardTitle className="pt-2">{p.title}</CardTitle>
            </CardHeader>
            <CardContent className="text-sm text-muted-foreground">{p.text}</CardContent>
          </Card>
        ))}
      </section>
    </div>
  );
}
