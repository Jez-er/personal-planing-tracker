"use client";

export default function ErrorPage({ retry }: { retry: () => void }) {
  return (
    <main role="alert" className="mx-auto max-w-6xl px-4 py-8 sm:px-8">
      <h1 className="text-2xl font-semibold">Не вдалося завантажити дані</h1>
      <p className="text-muted mt-2">Найчастіша причина — недоступна база. Перевір, що контейнер db працює: <code>docker compose ps</code>.</p>
      <button onClick={() => retry()} className="bg-accent text-on-accent mt-4 rounded-md px-4 py-2 font-medium">Спробувати ще раз</button>
    </main>
  );
}
