#!/usr/bin/env bash
# Первая установка API на сервер, от root:
#   bash first-launch.sh <файл настроек> [домен]
# Файл настроек — заполненный api.env.example (пароль базы — `openssl rand -hex 24`). Он копируется
# в /etc/cryven/api.env (root, 600), исходный файл после этого удаляется: копия секрета не остаётся.
# Шаги 1–6 из deploy/README.md: пользователь cryven, код в /opt/cryven, роль и база, службы, первый деплой,
# nginx и HTTPS (если указан домен). Повторный запуск безопасен: сделанные шаги пропускаются.
set -euo pipefail

DIR=/opt/cryven
API=$DIR/services/api
ENV_FILE=/etc/cryven/api.env
REPO=https://github.com/Imation405/cryven.git
REALIP=/etc/nginx/snippets/cloudflare-realip.conf

say() { printf '\n== %s\n' "$*"; }
fail() {
  echo "ошибка: $*" >&2
  exit 1
}
as_postgres() { (cd / && runuser -u postgres -- "$@"); }

main() {
  local src=${1:-} domain=${2:-} url pass
  [[ $(id -u) == 0 ]] || fail "запускать от root"
  [[ -n $src ]] || fail "использование: bash first-launch.sh <файл настроек> [домен]"
  [[ -f $src || -f $ENV_FILE ]] || fail "нет $src"
  [[ -z $domain || $domain =~ ^[a-z0-9.-]+$ ]] || fail "домен — латиницей, например api.example.com"

  say "1. пользователь cryven и код в $DIR"
  id cryven >/dev/null 2>&1 || useradd --system --user-group --no-create-home --shell /usr/sbin/nologin cryven
  [[ -d $DIR/.git ]] || git clone --quiet "$REPO" "$DIR"
  git -C "$DIR" fetch --quiet origin
  git -C "$DIR" cat-file -e origin/main:services/api/deploy/deploy.sh 2>/dev/null \
    || fail "в main ещё нет services/api/deploy — сначала слить PR A1.11"

  say "2. настройки $ENV_FILE"
  if [[ -f $ENV_FILE ]]; then
    echo "уже есть — не меняю"
  else
    install -d -m 700 /etc/cryven
    install -m 600 -o root -g root "$src" "$ENV_FILE"
  fi
  if [[ -f $src && $src != "$ENV_FILE" ]]; then
    rm -f -- "$src"
  fi

  say "3. роль и база PostgreSQL cryven"
  url=$(grep '^CRYVEN_DATABASE_URL=' "$ENV_FILE" | cut -d= -f2-)
  [[ $url =~ ^postgresql\+psycopg://cryven:([0-9a-f]{32,})@127\.0\.0\.1:5432/cryven$ ]] \
    || fail "CRYVEN_DATABASE_URL не по образцу api.env.example (пароль — openssl rand -hex 24)"
  pass=${BASH_REMATCH[1]}
  if [[ -z $(as_postgres psql -Atc "select 1 from pg_roles where rolname = 'cryven'") ]]; then
    # пароль — через stdin, не в аргументах команды
    printf "create role cryven login password '%s';\n" "$pass" | as_postgres psql -q -v ON_ERROR_STOP=1
  fi
  if [[ -z $(as_postgres psql -Atc "select 1 from pg_database where datname = 'cryven'") ]]; then
    as_postgres createdb --owner cryven cryven
  fi
  PGPASSWORD=$pass psql -h 127.0.0.1 -p 5432 -U cryven -d cryven -Atqc "select 1" >/dev/null \
    || fail "не подключиться к базе как cryven: пароль роли не совпадает с $ENV_FILE?"

  say "4. службы systemd"
  for unit in cryven-api.service cryven-backup.service cryven-backup.timer; do
    git -C "$DIR" show "origin/main:services/api/deploy/$unit" >"/etc/systemd/system/$unit"
  done
  systemctl daemon-reload
  systemctl enable --quiet cryven-api
  systemctl enable --now --quiet cryven-backup.timer

  say "5. первый деплой"
  "$API/deploy/deploy.sh"

  say "6. nginx и HTTPS"
  if [[ -z $domain ]]; then
    echo "домен не указан — пропускаю. Когда будет DNS-запись: bash $API/deploy/first-launch.sh $ENV_FILE <домен>"
  else
    nginx_site "$domain"
  fi

  say "готово"
  echo "API: http://127.0.0.1:$(grep '^CRYVEN_PORT=' "$ENV_FILE" | cut -d= -f2-)/v1/health${domain:+, https://$domain/v1/health}"
  echo "копии базы: systemctl list-timers cryven-backup.timer; обновление: $API/deploy/deploy.sh"
}

nginx_site() {
  local domain=$1 nets net site=/etc/nginx/sites-available/cryven-api
  if [[ ! -f $REALIP ]]; then
    nets=$(curl -fsS https://www.cloudflare.com/ips-v4; echo; curl -fsS https://www.cloudflare.com/ips-v6)
    {
      echo "# Реальный IP клиента за прокси Cloudflare (https://www.cloudflare.com/ips/, $(date +%F))."
      while read -r net; do
        [[ -z $net ]] && continue
        [[ $net =~ ^[0-9a-f.:]+/[0-9]+$ ]] || fail "неожиданная строка в списке Cloudflare: $net"
        echo "set_real_ip_from $net;"
      done <<<"$nets"
      echo "real_ip_header CF-Connecting-IP;"
    } >"$REALIP.new"
    mv "$REALIP.new" "$REALIP"
  fi
  git -C "$DIR" show origin/main:services/api/deploy/nginx-cryven-api.conf | sed "s/server_name api\.example\.com;/server_name $domain;/" >"$site"
  grep -q "server_name $domain;" "$site" || fail "не удалось вписать домен в $site"
  ln -sfn "$site" /etc/nginx/sites-enabled/cryven-api
  if ! nginx -t; then
    rm -f /etc/nginx/sites-enabled/cryven-api  # иначе сломанный конфиг помешает перезагрузке nginx для других сайтов
    fail "nginx -t не прошёл — сайт cryven-api отключён, остальные сайты не затронуты"
  fi
  systemctl reload nginx
  if certbot --nginx -d "$domain" --redirect --non-interactive; then
    curl -fsS "https://$domain/v1/health" && echo || echo "по https пока не отвечает — проверить позже: curl https://$domain/v1/health"
  else
    echo "сертификат не получен — DNS-запись $domain уже указывает на этот сервер? Повторить: certbot --nginx -d $domain --redirect"
  fi
}

main "$@"
exit
