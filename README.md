# Cryven

Мобильное приложение для изучения компьютерных сетей: уроки, визуальная симуляция обмена пакетами, инспектор пакетов, CLI-эмулятор, лабораторные работы, тренажёры и подготовка к CCNA.

- ТЗ и схема БД — [docs/TZ.md](docs/TZ.md)
- Правила для участников и ИИ-агентов — [AGENTS.md](AGENTS.md)
- Разделение работы на потоки A и B — [docs/SPLIT.md](docs/SPLIT.md)
- ТЗ потоков — [A: ядро и сервер](docs/TZ-A-core-server.md), [B: приложение](docs/TZ-B-app.md); контракты — [docs/CONTRACTS.md](docs/CONTRACTS.md)
- Свободные задачи — [docs/TASKS.md](docs/TASKS.md)

Статус: проектирование; начинается этап 0 (прототип).

## Запуск

Нужен Node.js 22.12+.

```bash
npm ci
npm test              # тесты всех пакетов
npm run typecheck     # проверка типов
npm run dev -w @cryven/playground   # песочница ядра: http://127.0.0.1:5173
```

