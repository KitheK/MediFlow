export const NotBuilt = ({ page }: { page: string }) => (
  <div className="card">
    <h1 className="text-xl font-bold text-gray-900">{page}</h1>
    <p className="mt-2 text-gray-600">This page isn't built yet.</p>
  </div>
);
