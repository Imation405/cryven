# API Cryven — инструкция

Для разработчика приложения (поток B) и для всех, кто проверяет сервер. Здесь — как пользоваться API по шагам,
с примерами, которые проверены на запущенном сервере. Точные правила — `docs/CONTRACTS.md` (раздел 2 — API,
раздел 3 — публикация контента); если инструкция и контракт расходятся, прав контракт.

- `docs/api/openapi.json` — точная схема всех методов; из неё генерируется клиент.
- `docs/api/examples/*.json` — примеры ответов; все проходят схему.
- `/docs` на запущенном сервере — интерактивная документация (Swagger UI): можно вызывать методы из браузера.

## 1. Запустить сервер у себя

Нужны Python 3.12+, Node 22.12+ и PostgreSQL. Команды — из `services/api` (подробнее — `services/api/README.md`):

```sh
python3 -m venv .venv && .venv/bin/pip install -e '.[dev]'
export CRYVEN_DATABASE_URL='postgresql+psycopg://USER@/cryven_dev?host=/var/run/postgresql'
export CRYVEN_SMS_PROVIDER=stub          # вход по телефону: код из SMS — в логе сервера
.venv/bin/alembic upgrade head
(cd ../.. && npm run content:bundle)     # проверка content/ и сборка пакета
.venv/bin/python -m app.content_import ../../dist/content-bundle.json --drafts
.venv/bin/uvicorn app.main:app --reload  # http://localhost:8000/docs
```

`--drafts` нужен, пока трек `basics` — черновик: без него API покажет только сценарии и глоссарий (раздел 6).
Вход через Apple и Google заработает, когда заданы `CRYVEN_APPLE_CLIENT_IDS` и `CRYVEN_GOOGLE_CLIENT_IDS`
(см. `services/api/.env.example`).

## 2. Общие правила

- Все пути начинаются с `/v1`. Запросы и ответы — JSON в UTF-8. Время — ISO 8601; сервер отдаёт UTC (`…Z`).
- Токен — в заголовке `Authorization: Bearer <access_token>`. Он нужен везде, кроме `/v1/health` и `/v1/auth/*`.
  Токен есть и у гостя, так что «без входа» приложение работает как гость.
- Лишние поля в теле запроса — ошибка 422, а не молчаливый пропуск: опечатка в имени поля видна сразу.
- Ошибка всегда одного вида:

  ```json
  {"error": {"code": "invalid_credentials", "message": "Неверный e-mail или пароль"}}
  ```

  `message` — для разработчика. Пользователю показывать свой текст по `code`. У части ошибок есть `details`:
  у 422 — список полей (`details.errors[]` с `loc`, `msg`, `type`), у 429 — `details.retry_after_s`.
- 429 — слишком часто: повторить не раньше, чем через `Retry-After` секунд (то же число — в `details.retry_after_s`).
- 503 — временно недоступно (`db_unavailable`, `content_unavailable`, `sms_unavailable`, `oauth_unavailable`).

## 3. Все методы

| Метод | Что делает | Токен |
|---|---|---|
| `GET /v1/health` | жив ли сервер и база | — |
| `POST /v1/auth/guest` | гостевой аккаунт | — |
| `POST /v1/auth/email/register`, `/email/login` | вход по e-mail и паролю | гостя, если есть |
| `POST /v1/auth/phone/otp`, `/phone/verify` | код по SMS и вход по нему | гостя, если есть (verify) |
| `POST /v1/auth/oauth/{apple\|google}` | вход по ID-токену Apple или Google | гостя, если есть |
| `POST /v1/auth/refresh` | новая пара токенов | — (refresh в теле) |
| `POST /v1/auth/logout` | закрыть сессию устройства | — (refresh в теле) |
| `GET`, `PATCH`, `DELETE /v1/me` | профиль; удаление аккаунта | да |
| `GET`, `PUT /v1/me/goals` | цели из онбординга | да |
| `GET /v1/content/manifest` | версии всего контента | да |
| `GET /v1/content/bundle` | весь контент одним ответом (для офлайна) | да |
| `GET /v1/tracks`, `/v1/tracks/{id}` | каталог; трек с уроками для экрана «Путь» | да |
| `GET /v1/lessons/{id}`, `/v1/scenarios/{id}` | урок с блоками; сценарий симуляции | да |
| `GET /v1/i18n/{locale}?since=` | тексты контента по ключам | да |
| `POST /v1/sync/events` | все действия ученика (онлайн и из офлайн-очереди) | да |
| `GET /v1/progress` | XP, уровень, серия, уроки, сценарии, тренажёры | да |
| `GET /v1/cards/due?limit=` | очередь повторения карточек | да |

## 4. Вход и токены

### Первый запуск — гость

```sh
curl -X POST $API/v1/auth/guest -H 'content-type: application/json' \
  -d '{"device":{"platform":"android","app_version":"1.0.0"}}'
```

```json
{"tokens": {"token_type": "Bearer", "access_token": "cva_yVed…", "access_expires_in_s": 900,
            "refresh_token": "cvr_c6tG…", "refresh_expires_in_s": 15552000},
 "user": {"id": 1, "display_name": null, "is_guest": true, "identities": [], "locale": "ru", "timezone": "Asia/Tashkent", …},
 "created": true, "merged_guest": false}
```

Так же отвечают все методы входа (`AuthResponse`). `platform` — `ios`, `android` или `web`.
У гостя нет пароля: его единственный ключ — refresh-токен. Потерял — аккаунт не восстановить.

### Токены

- `access_token` (`cva_…`) живёт 15 минут, `refresh_token` (`cvr_…`) — 180 дней. Токены непрозрачные: разбирать их
  нельзя, только хранить (в защищённом хранилище) и отправлять.
- 401 `token_expired` — обновить пару через `POST /v1/auth/refresh` `{"refresh_token": "…"}` и повторить запрос.
- Refresh одноразовый: ответ — новая пара, старый refresh больше не действует. Обновлять **одним запросом за раз**.
  Если ответ потерялся, повтор старого refresh в течение 2 минут снова даст пару; позже — сессия отзывается
  как украденная (401 `refresh_reused`).
- 401 `invalid_refresh` или `refresh_reused` — войти заново.
- `POST /v1/auth/logout` `{"refresh_token": "…"}` — всегда 204, даже если токен уже недействителен.

### E-mail и пароль

`POST /v1/auth/email/register` `{"email", "password" (8–128), "display_name"?, "device"}` → 201.
`POST /v1/auth/email/login` `{"email", "password", "device"}` → 200. E-mail приводится к нижнему регистру.
Ошибки: 409 `email_taken`; 401 `invalid_credentials` (что именно неверно — не сообщается);
429 `too_many_failed_logins` — 10 неверных паролей за 15 минут закрывают вход по этому e-mail до конца окна.

### Телефон (SMS-код)

1. `POST /v1/auth/phone/otp` `{"phone": "+998901234567"}` (формат E.164) → 202 `{"expires_in_s": 300, "retry_after_s": 60}`.
2. `POST /v1/auth/phone/verify` `{"phone", "code", "device"}` → 200; аккаунта с номером нет — создаётся (`created: true`).

Код — 6 цифр, живёт 5 минут, одноразовый; новый код отменяет прежний. Следующий код — не раньше `retry_after_s`,
не больше 5 SMS в час на номер. Ошибки: 429 `otp_too_soon`, `otp_send_limit`; 401 `invalid_code`
(`details.attempts_left`), 401 `code_expired` (истёк, использован или не запрашивался); после 5 неверных вводов —
429 `too_many_attempts`, нужен новый код. 503 `sms_unavailable` — SMS сейчас не отправить.

В разработке (`CRYVEN_SMS_PROVIDER=stub`) SMS никуда не уходит — код в логе сервера:
`SMS-заглушка, никуда не отправлено: …67 ← Код входа в Cryven: 307914. …`

### Apple и Google

`POST /v1/auth/oauth/apple` или `/google` `{"id_token", "nonce"?, "display_name"?, "device"}`.

- `id_token` — ID-токен, полученный на устройстве от Apple или Google. Сервер проверяет подпись, издателя,
  `aud` (client id нашего приложения) и срок.
- `nonce` — случайная строка, которую создаёт приложение. **Провайдеру передаётся её SHA-256 в hex**
  (в `signInAsync({ nonce })` для Apple — именно хеш), а серверу — исходная строка. Если nonce был у провайдера,
  без исходной строки вход не пройдёт.
- `display_name` — Apple сообщает имя приложению только при первом входе: прислать его сразу. У Google имя
  берётся из токена.
- E-mail из токена не сохраняется, аккаунты по нему не связываются: вход через Google с адресом, уже
  зарегистрированным по e-mail, создаёт отдельный аккаунт.
- Ошибки: 401 `invalid_id_token` (причина — в `message`), 503 `oauth_unavailable` (не настроено или ключи провайдера
  недоступны).

### Гость становится пользователем

Отправьте регистрацию или вход **с токеном гостя** в заголовке `Authorization`:

- аккаунта ещё нет — способ входа привязывается к гостю: тот же `id`, прогресс на месте, `created: false`;
- аккаунт уже есть — вход в него, прогресс гостя переносится (`merged_guest: true`), гость удаляется.

В обоих случаях сессия гостя закрывается — дальше работать с новой парой токенов из ответа. Недействительный токен
в таком запросе — 401, а не вход без гостя: так прогресс не теряется молча.

### Лимиты

По адресу клиента (IPv6 — по /64): гость — 60 в час, регистрация — 30 в час, вход по e-mail, проверка кода и
Apple/Google — по 60 за 15 минут, запрос SMS-кода — 20 в час. Превышение — 429 `rate_limited`.
Числа могут меняться — опираться на коды и `Retry-After`, а не на них.

## 5. Профиль

- `GET /v1/me` — профиль: `display_name`, `email`, `phone`, `avatar_url`, `locale`, `timezone`, `is_guest`,
  `identities` (подключённые способы входа: `email`, `phone`, `apple`, `google`).
- `PATCH /v1/me` — меняются только переданные поля. `display_name` и `avatar_url` (только `https://`) можно очистить
  через `null`; `locale` и `timezone` — нельзя. `timezone` — имя IANA (`Asia/Tashkent`): от него считаются дни серии.
- `DELETE /v1/me` — удалить аккаунт (требование App Store и Google Play). Необратимо; ответ 204.
- `PUT /v1/me/goals` `{"goal": "understand|ccna|mikrotik|job", "track"?, "exam_date"?, "daily_minutes": 5|15|30|60,
  "level_estimate"?}` — цели из онбординга, целиком. `GET /v1/me/goals` — 404 `goals_not_set`, если онбординг не пройден.

## 6. Контент

Контент — тот же JSON, что в `content/`; типы — из `@cryven/content-schema` и `@cryven/netsim` (в схеме поле
`x-ts-type`). Ссылки между материалами — по строковым id. Тексты — отдельно, по ключам (`title_key`, `md_key`…).

1. `GET /v1/content/manifest` — версия каждого материала:
   ```json
   {"content_version": "1", "tracks": [{"id": "basics", "version": 1}],
    "lessons": [{"id": "arp-basics", "version": 1}, …], "scenarios": […], "questions": […], "decks": […], "glossary_version": 1}
   ```
   `content_version` меняется при любом изменении контента. Сравните с кешем и скачайте только изменившееся.
2. Первый запуск и офлайн — `GET /v1/content/bundle`: всё сразу (треки, уроки, вопросы, колоды, глоссарий, сценарии).
   Точечно — `GET /v1/tracks/{id}` (трек и краткие данные его уроков для экрана «Путь»), `/v1/lessons/{id}`,
   `/v1/scenarios/{id}`. У каждого ответа есть `version`.
3. Тексты — `GET /v1/i18n/ru`: `{"locale": "ru", "version": 1, "full": true, "strings": {…}, "removed": []}`.
   Сохраните `version`; в следующий раз — `GET /v1/i18n/ru?since=1`: придут только изменённые строки и `removed`
   (ключи, которые удалить из кеша). `full: true` — пришли все строки заново, кеш заменить целиком.

Что видно: только опубликованное (на разработке — и черновики, если импорт с `--drafts`); урок — только в видимом
треке; тексты — только видимых материалов. Неизвестный тип блока приложение пропускает, а не падает.
Вопросы приходят вместе с ответами: проверка — на устройстве функцией `checkAnswer` из `@cryven/content-schema`.
503 `content_unavailable` — контент на сервер ещё не загружен.

## 7. Прогресс: события

Все действия ученика — шаги урока, ответы, сценарии, тренажёры, оценки карточек — это события
`POST /v1/sync/events`, и онлайн, и из офлайн-очереди. Отдельных методов «записать прогресс» нет; XP считает
только сервер.

```json
{"events": [
  {"client_event_id": "11111111-1111-4111-8111-111111111111", "client_ts": "2027-01-02T14:00:00+05:00",
   "type": "lesson.progress", "payload": {"lesson": "arp-basics", "version": 1, "block": 3}},
  {"client_event_id": "33333333-3333-4333-8333-333333333333", "client_ts": "2027-01-02T14:10:00+05:00",
   "type": "lesson.complete", "payload": {"lesson": "arp-basics", "version": 1, "score_pct": 80}}
]}
```

Типы и `payload`:

- `lesson.progress` — `{lesson, version, block}`: до какого блока дошёл;
- `lesson.complete` — `{lesson, version, score_pct?}`: урок пройден, `score_pct` — итог мини-квиза;
- `quiz.answer` — `{question, context: lesson|test|daily, context_id?, answer, correct, time_ms}`: `correct` — результат `checkAnswer`;
- `scenario.view` — `{scenario, completed}`;
- `trainer.session` — `{skill, mode: practice|sprint|daily, correct, total, duration_s}`: итог серии задач тренажёра;
- `card.review` — `{card, rating: 1|2|3|4}`: 1 — Снова, 2 — Трудно, 3 — Хорошо, 4 — Легко.

Правила:

- `client_event_id` (UUID) создаётся на устройстве один раз; при повторной отправке — тот же. Повтор не ошибка:
  событие попадёт в `duplicates` и не применится второй раз.
- `client_ts` — обязательно с часовым поясом (без пояса — 422). Время больше чем на 5 минут впереди сервера — `rejected`.
- Не больше 500 событий в пачке. События применяются по `client_ts`, поэтому опоздавшее офлайн-событие встаёт на своё место.
- Ответ: `accepted`, `duplicates`, `rejected` (`unknown_type`, `future_timestamp`, `unknown_content`, `unknown_version`),
  `server_time` и итоговый `progress`. **Удалить из очереди все три списка**: `rejected` не будут приняты никогда.
  Ошибка формы известного события — 422 на всю пачку (это ошибка клиента).

```json
{"accepted": ["…", "…", "…", "…"], "duplicates": [],
 "rejected": [{"client_event_id": "…", "code": "unknown_content", "message": "Урок no-such-lesson не опубликован"}],
 "progress": {"xp_total": 23, "xp_today": 23, "level": 1, "next_level_at": 50,
              "streak": {"current": 1, "best": 1, "freezes_left": 0, "active_today": true, …},
              "lessons": {"arp-basics": {"status": "completed", "last_block": 3, "score_pct": 80, …}}, …}}
```

XP (показывать из `progress`, не считать самому): урок — 10 + `score_pct` / 10, один раз; сценарий досмотрен — 5,
один раз; верный ответ вне урока — 1, тренажёр — 1 за верную задачу (по 30 в день на каждый источник);
карточка, которую пора повторять (или новая), — 1 / 2 / 3 / 3 за оценку 1–4. Уровень L — от 25·L·(L−1) XP (0, 50, 150, 300…).
Серия — дни подряд с любым принятым событием по часовому поясу профиля; `active_today: false` — повод напомнить.

- `GET /v1/progress` — та же сводка без отправки событий: ещё `scenarios`, `trainers`, `objectives`
  (освоение пунктов программы, 0..1).
- `GET /v1/cards/due?limit=50` (1–200) — очередь повторения: сначала карточки, срок которых наступил, затем новые из
  пройденных уроков (не больше 20 новых в день, `new_available` — сколько ещё). Оценки — событиями `card.review`.

## 8. Порядок работы приложения

1. Первый запуск: `POST /v1/auth/guest`, сохранить токены.
2. `GET /v1/content/manifest` → изменилось — `bundle` (или точечно) → `GET /v1/i18n/ru?since=<сохранённая версия>`.
3. Действия ученика — в локальную очередь событий → `POST /v1/sync/events` пачками → удалить `accepted` + `duplicates`
   + `rejected` → показать `progress` из ответа.
4. 401 `token_expired` → один `refresh` → повторить запрос. `invalid_refresh` / `refresh_reused` → экран входа.
5. Регистрация и вход — с токеном гостя; дальше — новые токены из ответа.
6. 429 и 503 — повторить после `Retry-After`; без него — с нарастающей паузой.

## 9. Коды ошибок

- 401: `unauthorized` (нет токена или он недействителен), `token_expired`, `invalid_credentials`, `invalid_refresh`,
  `refresh_reused`, `invalid_code`, `code_expired`, `invalid_id_token`
- 404: `not_found`, `goals_not_set`
- 405: `method_not_allowed`
- 409: `email_taken`
- 422: `validation_error`
- 429: `rate_limited`, `too_many_failed_logins`, `otp_too_soon`, `otp_send_limit`, `too_many_attempts`
- 501: `not_implemented` — метод описан, но ещё не сделан (`x-status: planned`); сейчас таких нет
- 503: `db_unavailable`, `content_unavailable`, `sms_unavailable`, `oauth_unavailable`
