"use client";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <div role="alert">
      <h1 className="text-2xl font-semibold">Не вдалося прочитати базу</h1>
      <p className="text-muted mt-2">Перевір, що контейнер db працює: <code>docker compose ps</code>.</p>
      <button onClick={() => retry()} className="bg-accent text-on-accent mt-4 rounded-md px-4 py-2 font-medium">Спробувати ще раз</button>
    </div>
  );
}
