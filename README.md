# personal-planing-tracker

Локальна аналітика планування на даних TickTick. TickTick лише читається.

## Етап 0: розвідка API

1. Створи `.env` з шаблону та встав у нього токен (TickTick Web → Settings → Account → API Token):

   ```bash
   cp .env.example .env
   ```

2. Запусти розвідку. Потрібен Node 22.18+, залежності ставити не треба:

   ```bash
   node scripts/probe.ts
   ```

   Або без Node, через Docker:

   ```bash
   docker run --rm -v "$PWD":/app -w /app node:22 node scripts/probe.ts
   ```

Результат: `docs/api-findings.md` (лише агрегати) і `data/probe/raw.json` (сирі дані, не потрапляють у git).

## Перевірка коду

```bash
npm ci && npm run typecheck && npm test
```
