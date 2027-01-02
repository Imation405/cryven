#!/usr/bin/env bash
# Обновление API на сервере, от root: services/api/deploy/deploy.sh [ревизия]   (по умолчанию origin/main)
#
# Шаги: код → сборка контента → зависимости Python → копия базы → миграции → импорт контента →
# перезапуск → проверка /v1/health. Любая ошибка останавливает скрипт; до перезапуска отвечает прежняя версия.
# Настройки — из /etc/cryven/api.env (CRYVEN_ENV_FILE). Подробности — deploy/README.md.
#
# Всё тело — в функции: bash дочитывает скрипт по мере выполнения, а git checkout может подменить этот файл.
set -euo pipefail

fail() {
  echo "ошибка: $*" >&2
  exit 1
}

main() {
  local api root env_file rev line port
  api=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
  root=$(cd "$api/../.." && pwd)
  env_file=${CRYVEN_ENV_FILE:-/etc/cryven/api.env}
  rev=${1:-origin/main}

  exec 9>"${CRYVEN_DEPLOY_LOCK:-/run/lock/cryven-deploy.lock}"
  flock -n 9 || fail "деплой уже идёт"

  # Тот же файл читает systemd (EnvironmentFile): строки KEY=value без кавычек, # — комментарий.
  [[ -r $env_file ]] || fail "нет $env_file (пример — deploy/api.env.example)"
  while IFS= read -r line || [[ -n $line ]]; do
    [[ -z $line || $line == \#* ]] && continue
    export "$line"
  done <"$env_file"
  port=${CRYVEN_PORT:?в $env_file нет CRYVEN_PORT}

  # Node — для сборки контента. У root он бывает только через nvm: тогда подключаем nvm (он не терпит set -eu).
  if ! command -v npm >/dev/null && [[ -s ${NVM_DIR:-$HOME/.nvm}/nvm.sh ]]; then
    set +eu
    . "${NVM_DIR:-$HOME/.nvm}/nvm.sh"
    set -eu
  fi
  command -v npm >/dev/null || fail "нет node/npm в PATH (нужен Node 22.15+ для сборки контента)"

  cd "$root"
  [[ -z $(git status --porcelain --untracked-files=no) ]] || fail "в $root есть незакоммиченные правки — деплой только из чистой копии"
  git fetch --quiet origin
  git checkout --quiet --detach "$rev"
  echo "== код: $(git log -1 --format='%h %s')"

  # Для сборки контента нужны только связи пакетов монорепозитория, без приложений и dev-зависимостей
  npm ci --omit=dev --no-audit --no-fund --loglevel=error --workspace=@cryven/content-schema
  npm run -s content:bundle

  cd "$api"
  [[ -x .venv/bin/python ]] || python3 -m venv .venv
  .venv/bin/pip install --quiet --disable-pip-version-check -e .

  echo "== копия базы перед миграциями"
  .venv/bin/python -m app.backup create --label predeploy
  .venv/bin/alembic upgrade head
  local drafts=()
  if [[ ${CRYVEN_CONTENT_DRAFTS:-0} == 1 ]]; then
    drafts=(--drafts)  # тестовый сервер: черновики тоже видны (api.env.example)
  fi
  .venv/bin/python -m app.content_import "$root/dist/content-bundle.json" "${drafts[@]}"

  # 9>&- — запущенный сервер не должен унаследовать блокировку деплоя (иначе следующий деплой «уже идёт»)
  if [[ -n ${CRYVEN_RESTART_CMD:-} ]]; then
    bash -c "$CRYVEN_RESTART_CMD" 9>&-
  else
    systemctl restart cryven-api 9>&-
  fi
  for _ in $(seq 1 30); do
    if curl -fs --max-time 2 "http://127.0.0.1:$port/v1/health"; then
      echo
      echo "== готово: $(git -C "$root" log -1 --format='%h')"
      return 0
    fi
    sleep 1
  done
  fail "API не ответил на /v1/health за 30 с — смотреть journalctl -u cryven-api -n 50"
}

main "$@"
exit
