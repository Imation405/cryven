#!/usr/bin/env bash
# Выполнить команду с настройками сервера из /etc/cryven/api.env (CRYVEN_ENV_FILE), из services/api:
#   deploy/env.sh .venv/bin/python -m app.backup restore /var/backups/cryven/<файл>.dump
# Переменные, уже заданные в окружении, файл не меняет — так команду можно направить в другую базу:
#   CRYVEN_DATABASE_URL=… deploy/env.sh .venv/bin/python -m app.backup restore <файл>
# Файл читается построчно, а не выполняется как shell (в адресе базы бывают & и ?).
set -euo pipefail

env_file=${CRYVEN_ENV_FILE:-/etc/cryven/api.env}
[[ -r $env_file ]] || { echo "ошибка: нет $env_file (пример — deploy/api.env.example)" >&2; exit 1; }
while IFS= read -r line || [[ -n $line ]]; do
  [[ -z $line || $line == \#* ]] && continue
  [[ -v ${line%%=*} ]] || export "$line"
done <"$env_file"
exec "$@"
