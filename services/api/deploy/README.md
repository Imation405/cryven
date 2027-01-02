# Деплой и эксплуатация API (A1.11)

Один сервер с Linux и systemd: PostgreSQL, API за nginx, ежедневные копии базы. Требования ТЗ (раздел 4):
секреты только в переменных окружения, логи без персональных данных, копия базы ежедневно, хранение 14 дней.

```
/opt/cryven                 клон репозитория, владелец root; API — services/api, его .venv там же
/etc/cryven/api.env         настройки и секреты: root, 600 (пример — api.env.example)
/var/backups/cryven         копии базы: root, 700, файлы 600, хранятся 14 дней
127.0.0.1:8150              uvicorn, 2 процесса, пользователь cryven без права записи в код (cryven-api.service)
nginx :443 → 127.0.0.1:8150 HTTPS, журнал без IP (nginx-cryven-api.conf)
```

| Файл | Что это |
|---|---|
| `first-launch.sh` | первая установка одной командой: шаги 1–6 ниже (повторный запуск безопасен) |
| `deploy.sh` | обновление: код → контент → копия базы → миграции → импорт → перезапуск → проверка `/v1/health` |
| `env.sh` | выполнить команду с настройками из `/etc/cryven/api.env` (восстановление, ручные проверки) |
| `api.env.example` | все переменные сервера с пояснениями |
| `cryven-api.service` | служба API |
| `cryven-backup.service`, `cryven-backup.timer` | ежедневная копия базы в 03:30 |
| `nginx-cryven-api.conf` | сайт nginx: прокси, `X-Forwarded-For`, журнал без IP, настоящий IP за Cloudflare |

## Что нужно на сервере

Ubuntu 24.04 или другой Linux с systemd; Python 3.12+ с `venv`; PostgreSQL, причём `pg_dump` — той же версии, что
сервер, или новее; Node 22.15+ (только для сборки контента; можно через nvm у root — скрипты подключат его сами);
nginx и certbot; git и curl. Домен с A/AAAA-записью на сервер.

## Первая установка (от root)

Быстрый путь — одна команда. Файл настроек — заполненный `api.env.example` (пароль базы — `openssl rand -hex 24`);
скрипт копирует его в `/etc/cryven/api.env` и удаляет исходный, чтобы копия секрета не осталась. Без домена
шаг 6 пропускается — его можно сделать позже той же командой с доменом.

```sh
bash services/api/deploy/first-launch.sh <файл настроек> [api.<домен>]
```

То же самое вручную:

```sh
# 1. Пользователь службы и код
useradd --system --user-group --no-create-home --shell /usr/sbin/nologin cryven
git clone https://github.com/Imation405/cryven.git /opt/cryven

# 2. База: роль с паролем. Пароль сгенерировать (openssl rand -hex 24) и ввести по запросу
sudo -u postgres createuser --pwprompt cryven
sudo -u postgres createdb --owner cryven cryven

# 3. Настройки: скопировать пример и вписать пароль в CRYVEN_DATABASE_URL
install -d -m 700 /etc/cryven
install -m 600 /opt/cryven/services/api/deploy/api.env.example /etc/cryven/api.env
editor /etc/cryven/api.env

# 4. Службы и таймер копий
cp /opt/cryven/services/api/deploy/cryven-{api.service,backup.service,backup.timer} /etc/systemd/system/
systemctl daemon-reload
systemctl enable cryven-api
systemctl enable --now cryven-backup.timer

# 5. Первый деплой: создаёт .venv, таблицы, загружает контент, запускает API
/opt/cryven/services/api/deploy/deploy.sh

# 6. nginx и HTTPS: в конфиге заменить api.example.com на свой домен
cp /opt/cryven/services/api/deploy/nginx-cryven-api.conf /etc/nginx/sites-available/cryven-api
ln -s /etc/nginx/sites-available/cryven-api /etc/nginx/sites-enabled/cryven-api
nginx -t && systemctl reload nginx
certbot --nginx -d api.<домен>
curl https://api.<домен>/v1/health     # {"status":"ok",…,"db":"ok"}
```

Если на домене уже есть сайт (так на сервере с песочницей: `cryven.dejaswyf.com`), `first-launch.sh` запускают
без домена, а в существующий `server` добавляют API по пути — все пути контракта начинаются с `/v1/`:

```nginx
location ^~ /v1/ {
    auth_basic off;                      # если сайт под паролем — API открыт для приложений
    access_log /var/log/nginx/cryven-api.log cryven_api;
    client_max_body_size 1m;
    proxy_pass http://127.0.0.1:8150;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $remote_addr;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_read_timeout 30s;
}
```

`log_format cryven_api` и `include snippets/cloudflare-realip.conf;` — как в `nginx-cryven-api.conf`.

Конфиг nginx подключает `snippets/cloudflare-realip.conf`: адреса Cloudflare с https://www.cloudflare.com/ips/
и `real_ip_header CF-Connecting-IP;` (`first-launch.sh` создаёт файл, если его нет). Без этого за прокси Cloudflare все
клиенты видны с адресов Cloudflare и упираются в общий лимит входа (`app/limits.py`). Без Cloudflare это безопасно:
заголовку верят только от адресов Cloudflare.

## Обновление

```sh
/opt/cryven/services/api/deploy/deploy.sh            # последний main
/opt/cryven/services/api/deploy/deploy.sh <коммит>   # конкретная ревизия, например для отката кода
```

- Деплой идёт только из чистой копии: правки прямо на сервере скрипт не затрёт, а остановится.
- Любая ошибка останавливает скрипт. До шага перезапуска отвечает прежняя версия.
- Перед миграциями делается копия `cryven-predeploy-….dump`. Миграции идут только вперёд: если новая версия испортила
  данные, откат кода их не вернёт — нужно восстановление из этой копии (ниже).
- Публикуется только контент не в статусе черновика. `CRYVEN_CONTENT_DRAFTS=1` в `api.env` — и черновики
  (тестовый сервер, пока контент не принят); для пользователей магазинов — `0`.
- Правка самого `deploy.sh` действует со следующего запуска.

## Резервные копии

- Каждый день в 03:30 (плюс случайная задержка до 15 минут) — `cryven-backup.timer`. Если сервер был выключен, копия
  делается после включения. Ещё одна копия делается перед каждым деплоем.
- Копия проверяется — архив читается целиком — и только потом получает постоянное имя. После удачной копии удаляются
  копии старше 14 дней. Неудачная копия старые не трогает.
- Посмотреть: `systemctl list-timers cryven-backup.timer`, `journalctl -u cryven-backup -n 20`, `ls -l /var/backups/cryven`.
- Сделать копию сейчас: `systemctl start cryven-backup`.
- Копии содержат все данные пользователей: e-mail, телефоны, хеши паролей. Обращаться с ними как с секретом.
- Копии на диске того же сервера не спасут при потере сервера. Их нужно раз в сутки увозить на другую машину или
  в хранилище. **Пока не настроено** — нужно решить куда.

### Восстановление

Восстанавливать можно только в пустую базу. В базе с таблицами команда откажется работать, поэтому рабочую базу
случайно не затереть. Восстановление идёт одной транзакцией: при ошибке база остаётся пустой.

```sh
systemctl stop cryven-api
sudo -u postgres psql -c 'alter database cryven rename to cryven_broken'   # испорченную — не удалять сразу
sudo -u postgres createdb --owner cryven cryven
cd /opt/cryven/services/api
deploy/env.sh .venv/bin/python -m app.backup restore /var/backups/cryven/<файл>.dump
# → восстановлено в cryven: таблиц 20, строк …; миграция 0007 — последняя
systemctl start cryven-api
```

Если миграция в копии не последняя (копия старше кода), выполнить `deploy/env.sh .venv/bin/alembic upgrade head`
до запуска API.

### Проверка восстановления — раз в месяц

Последняя копия разворачивается в отдельную базу. Рабочая база и API при этом не затрагиваются.

```sh
sudo -u postgres createdb --owner cryven cryven_check
cd /opt/cryven/services/api
CRYVEN_DATABASE_URL=$(grep '^CRYVEN_DATABASE_URL=' /etc/cryven/api.env | cut -d= -f2- | sed 's#/cryven$#/cryven_check#') \
  deploy/env.sh .venv/bin/python -m app.backup restore "$(ls -t /var/backups/cryven/*.dump | head -1)"
sudo -u postgres dropdb cryven_check
```

Проверено на пробном сервере: копия, восстановление в новую базу, сравнение с рабочей — данные совпали. Те же шаги
проверяют тесты `tests/test_backup.py`.

## Секреты

- Живут только в `/etc/cryven/api.env` (root, 600). systemd передаёт их процессу, в репозитории лежат только примеры
  (`.env.example`, `api.env.example`), `.env` в `.gitignore`.
- Сейчас секрет один — пароль базы. Ключ SMS-провайдера появится, когда провайдер будет выбран. Client id Apple
  и Google — не секрет.
- Пароль базы передаётся `pg_dump` через окружение, не в аргументах команды: аргументы видят все пользователи машины.
- Сменить пароль базы: `sudo -u postgres psql -c '\password cryven'`, вписать новый в `api.env`,
  `systemctl restart cryven-api`.

## Логи

- `journalctl -u cryven-api` — запуск и ошибки. Журнала запросов (IP, адреса) у uvicorn нет: `--no-access-log`.
- В тексте ошибок SQL нет значений параметров (`hide_parameters` в `app/db.py`).
- nginx пишет свой журнал в формате `cryven_api`: время, метод, путь без строки запроса, статус, размер и время ответа.
  IP в нём нет.
