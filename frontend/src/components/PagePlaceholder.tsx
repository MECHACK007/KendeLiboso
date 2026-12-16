/**
 * Squelette temporaire d'une page : rappelle ce que la page doit faire
 * selon le cahier des charges, en attendant l'implémentation.
 */
export function PagePlaceholder({
  title,
  subtitle,
  cdcf,
  todo,
}: {
  title: string;
  subtitle?: string;
  cdcf: string; // référence dans le CDCF, ex : "Phase B — Étape 5"
  todo: string[];
}) {
  return (
    <section className="mx-auto w-full max-w-3xl px-6 py-12">
      <p className="text-xs uppercase tracking-widest text-cyan">{cdcf}</p>
      <h1 className="mt-2 text-3xl font-bold">{title}</h1>
      {subtitle && <p className="mt-2 text-muted">{subtitle}</p>}
      <ul className="mt-8 space-y-2 rounded-xl border border-border bg-surface p-6 text-sm">
        {todo.map((item) => (
          <li key={item} className="flex gap-2">
            <span className="text-emerald">○</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
