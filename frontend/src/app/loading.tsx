// Limite Suspense globale : affichée pendant le chargement des routes dynamiques
// (params, données Firestore). Requise par Cache Components.
export default function Loading() {
  return (
    <div className="flex flex-1 items-center justify-center p-12 text-sm text-muted">
      Ascension en cours…
    </div>
  );
}
