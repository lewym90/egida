#!/usr/bin/env bash
# Instalator EGIDY na VPS. Bezpieczny dla innych aplikacji (np. Typer):
#  - działa tylko w /opt/egida i na własnym użytkowniku „egida” (bez uprawnień roota),
#  - nie używa apt, nie rusza /opt/typer, nie zmienia crona roota ani Caddy.
# Użycie:  bash install.sh          (instalacja)
#          bash install.sh --cron   (włączenie automatycznego uruchamiania co 5 min)
#          bash install.sh --uncron (wyłączenie)
#          bash install.sh --neptun-cron  (dziennik NEPTUN co minutę, tryb cichy) / --neptun-uncron
#          bash install.sh --neptun-tg-cron  (powiadomienia Telegram z NEPTUN: obiekt <100 km od granicy i tor w jej stronę) / --neptun-tg-uncron
#          bash install.sh --relay-caddy (JEDYNA opcja dotykająca Caddy: dodaje własny plik conf.d/egida-neptun.caddy z trasą /egida/neptun/*;
#                                     Caddyfile i cudze pliki zostają nietknięte; test konfiguracji przed przeładowaniem i automatyczne wycofanie)
#          bash install.sh --relay-off  (wyłączenie przekaźnika NEPTUN dla telefonów) / --relay-on (ponowne włączenie)
#          bash install.sh --whatsapp   (kopie powiadomień kanału Telegram woj. lubelskiego do grupy WhatsApp przez Gońca: sam zakłada kanał
#                                     „egida-lubelskie”, wpisuje klucz do /opt/egida/env i wysyła próbę) / --whatsapp-off / --whatsapp-on
#          bash install.sh --watchdog-cron  (strażnik komunikatów co 10 min; pisze do Ciebie na Telegram, gdy dane nie docierają) / --watchdog-uncron
set -euo pipefail
BASE=/opt/egida
REPO="${EGIDA_REPO:-lewym90/egida}"
US=egida
say() { printf '\n== %s\n' "$*"; }
die() { printf '\nBŁĄD: %s\n' "$*" >&2; exit 1; }
[ "$(id -u)" = 0 ] || die "Uruchom jako root (jesteś zalogowany jako root w Termiusie – wystarczy wkleić polecenie)."

if [ "${1:-}" = "--cron" ]; then
  [ -f "$BASE/env" ] || die "Najpierw zrób zwykłą instalację: bash install.sh"
  ( crontab -u "$US" -l 2>/dev/null | grep -v '# egida_poll' || true; echo "*/5 * * * * bash $BASE/repo/server/run.sh >> $BASE/log.txt 2>&1 # egida_poll" ) | crontab -u "$US" -
  echo "Włączono. Sprawdź za 6 minut:  tail -n 20 $BASE/log.txt"; exit 0
fi
if [ "${1:-}" = "--neptun-cron" ]; then
  [ -f "$BASE/env" ] || die "Najpierw zrób zwykłą instalację: bash install.sh"
  ( crontab -u "$US" -l 2>/dev/null | grep -v '# egida_neptun' || true; echo "* * * * * bash $BASE/repo/server/run-neptun.sh # egida_neptun" ) | crontab -u "$US" -
  echo "Włączono dziennik NEPTUN (co minutę). Podgląd: tail -n 5 $BASE/neptun-run.txt"; exit 0
fi
if [ "${1:-}" = "--neptun-uncron" ]; then
  ( crontab -u "$US" -l 2>/dev/null | grep -v '# egida_neptun' || true ) | crontab -u "$US" - ; echo "Wyłączono dziennik NEPTUN."; exit 0
fi
if [ "${1:-}" = "--neptun-tg-cron" ]; then
  [ -f "$BASE/env" ] || die "Najpierw zrób zwykłą instalację: bash install.sh"
  ( crontab -u "$US" -l 2>/dev/null | grep -v '# egida_neptun_tg' || true; echo "* * * * * bash $BASE/repo/server/run-neptun-watch.sh # egida_neptun_tg" ) | crontab -u "$US" -
  echo "Włączono powiadomienia NEPTUN → Telegram. Podgląd bez wysyłki: runuser -u egida -- bash -c 'set -a; . $BASE/env; cd $BASE/repo/server && $BASE/node/bin/node neptun-watch.mjs --preview'"; echo "Log: tail -n 20 $BASE/neptun-watch-log.txt"; exit 0
fi
if [ "${1:-}" = "--neptun-tg-uncron" ]; then
  ( crontab -u "$US" -l 2>/dev/null | grep -v '# egida_neptun_tg' || true ) | crontab -u "$US" - ; echo "Wyłączono powiadomienia NEPTUN → Telegram."; exit 0
fi
set_env() { # set_env NAZWA WARTOŚĆ – podmienia albo dopisuje linię w /opt/egida/env (uprawnienia zostają 600, właściciel egida)
  local tmp; tmp=$(mktemp); grep -v "^$1=" "$BASE/env" > "$tmp" || true; printf '%s=%s\n' "$1" "$2" >> "$tmp"
  cat "$tmp" > "$BASE/env"; rm -f "$tmp"; chown "$US":"$US" "$BASE/env"; chmod 600 "$BASE/env"
}
wa_test() { runuser -u "$US" -- bash -c "set -a; . '$BASE/env'; set +a; cd '$BASE/repo/server' && '$BASE/node/bin/node' wa-mirror.mjs --test"; }
if [ "${1:-}" = "--whatsapp" ]; then
  [ -f "$BASE/env" ] || die "Najpierw zrób zwykłą instalację: bash install.sh"
  command -v goniec >/dev/null || die "Nie widzę Gońca (polecenie goniec). Najpierw zainstaluj bota WhatsApp – instrukcja w repozytorium lewym90/goniec."
  WA_ID="${2:-egida-lubelskie}"; WA_NAZWA="${3:-EGIDA Lubelskie}"; WA_REG="${4:-lubelskie}"
  PORT=$( . /etc/goniec.env 2>/dev/null; echo "${GONIEC_PORT:-}" )
  if grep -q '^GONIEC_KLUCZ=gon_' "$BASE/env" && [ "${FORCE_NEW_KEY:-}" != 1 ]; then
    say "Klucz Gońca jest już w $BASE/env – nie zakładam kanału drugi raz"
  else
    say "Zakładam kanał Gońca „$WA_ID” (grupa WhatsApp „$WA_NAZWA”)"
    OUT=$(goniec kanal "$WA_ID" "$WA_NAZWA" 2>&1 || true)
    if ! printf '%s' "$OUT" | grep -q '"klucz"'; then
      printf '%s' "$OUT" | grep -q 'już istnieje' || die "Goniec nie założył kanału: $(printf '%s' "$OUT" | head -n 3)"
      echo "Kanał już istnieje – biorę dla niego nowy klucz (stary przestaje działać)."
      OUT=$(goniec klucz "$WA_ID" 2>&1 || true)
    fi
    KEY=$(printf '%s' "$OUT" | grep -o '"klucz": *"gon_[^"]*"' | head -n1 | sed 's/.*"\(gon_[^"]*\)"/\1/')
    [ -n "$KEY" ] || die "Nie odczytałem klucza z odpowiedzi Gońca: $(printf '%s' "$OUT" | grep -v klucz | head -n 3)"
    set_env GONIEC_KLUCZ "$KEY"; unset KEY OUT
    echo "Klucz zapisany w $BASE/env (nie pokazuję go)."
  fi
  if [ -n "$PORT" ]; then set_env GONIEC_URL "http://127.0.0.1:$PORT"; else set_env GONIEC_URL "https://188-68-247-201.sslip.io/goniec-api"; fi
  set_env GONIEC_REGIONY "$WA_REG"
  rm -f "$BASE/whatsapp.off"
  say "Wiadomość próbna"
  wa_test || die "Próba nie przeszła – wklej mi cały wynik."
  echo; echo "Gotowe. Każde powiadomienie z kanału Telegram woj. $WA_REG pójdzie też do grupy „$WA_NAZWA” na WhatsAppie."
  echo "Wyłączenie: bash $BASE/repo/server/install.sh --whatsapp-off"; exit 0
fi
if [ "${1:-}" = "--whatsapp-off" ]; then runuser -u "$US" -- touch "$BASE/whatsapp.off"; echo "Wyłączono kopie na WhatsApp (Telegram działa jak dotąd). Włączenie: --whatsapp-on"; exit 0; fi
if [ "${1:-}" = "--whatsapp-on" ]; then rm -f "$BASE/whatsapp.off"; echo "Włączono kopie na WhatsApp."; wa_test || true; exit 0; fi
if [ "${1:-}" = "--relay-caddy" ]; then
  CF=/etc/caddy/Caddyfile; CD=/etc/caddy/conf.d; SNIP="$CD/egida-neptun.caddy"; PORT="${NEPTUN_RELAY_PORT:-18960}"
  command -v caddy >/dev/null || die "Brak Caddy na serwerze."
  [ -d "$CD" ] || die "Brak folderu $CD – nie zgaduję konfiguracji, napisz do mnie."
  grep -q "import /etc/caddy/conf.d/\*.caddy" "$CF" || die "Caddyfile nie wczytuje plików z $CD – nie ruszam, napisz do mnie."
  HOST=$(grep -B1 -m1 "import /etc/caddy/conf.d/\*.caddy" "$CF" | head -n1 | awk '{print $1}')
  [ -n "$HOST" ] || die "Nie umiem odczytać adresu strony z Caddyfile."
  # Port: wolny albo zajęty przez przekaźnik EGIDA (użytkownik egida). Cudzy proces = przerywam.
  OWNER=$(ss -tlnpH "sport = :$PORT" 2>/dev/null | grep -o 'pid=[0-9]*' | head -n1 | cut -d= -f2 || true)
  if [ -n "$OWNER" ] && [ "$(ps -o user= -p "$OWNER" | tr -d ' ')" != "$US" ]; then die "Port $PORT zajmuje inny program (pid $OWNER) – nie ruszam."; fi
  # Wszystkie istniejące trasy (strona główna + ścieżki z conf.d): kod odpowiedzi PRZED zmianą.
  PATHS="/ $( { cat "$CD"/*.caddy 2>/dev/null | grep -oE '^[[:space:]]*(handle_path|handle|route|reverse_proxy)[[:space:]]+/[^ {]+' | awk '{print $2}' | sed 's/\*$//' | grep -v '^/egida/neptun' | sort -u | tr '\n' ' '; } || true )"
  codes() { for p in $PATHS; do printf '%s=%s ' "$p" "$(curl -s -o /dev/null -m 10 -w '%{http_code}' "https://$HOST$p" || echo ERR)"; done; }
  BEFORE=$(codes); echo "Trasy przed zmianą: $BEFORE"
  BAK=""; [ -f "$SNIP" ] && { BAK="$SNIP.bak-$(date +%Y%m%d-%H%M%S)"; cp -a "$SNIP" "$BAK"; }
  restore() { if [ -n "$BAK" ]; then mv -f "$BAK" "$SNIP"; else rm -f "$SNIP"; fi; }
  cat > "$SNIP" <<CADDY
# EGIDA – przekaźnik NEPTUN (dodane przez: bash /opt/egida/repo/server/install.sh --relay-caddy). Tylko odczyt, tylko ta ścieżka.
handle /egida/neptun/* {
	reverse_proxy 127.0.0.1:$PORT
}
CADDY
  chmod 644 "$SNIP"
  if ! caddy validate --config "$CF" --adapter caddyfile >/tmp/egida-caddy-validate.txt 2>&1; then
    restore; tail -n 5 /tmp/egida-caddy-validate.txt; die "Test konfiguracji Caddy nie przeszedł – wycofałem zmianę, Caddy działa jak przedtem."
  fi
  systemctl reload caddy || { restore; systemctl reload caddy || true; die "Przeładowanie Caddy nie udało się – wycofałem zmianę."; }
  sleep 3
  AFTER=$(codes); echo "Trasy po zmianie:   $AFTER"
  if [ "$BEFORE" != "$AFTER" ]; then
    restore; caddy validate --config "$CF" --adapter caddyfile >/dev/null 2>&1 && systemctl reload caddy
    die "Któraś z istniejących tras odpowiada inaczej niż przed zmianą – wycofałem zmianę. Wklej mi obie linie „Trasy…”."
  fi
  [ -n "$BAK" ] && rm -f "$BAK"
  echo "Gotowe: https://$HOST/egida/neptun/health →"; curl -s -m 10 "https://$HOST/egida/neptun/health"; echo; exit 0
fi
if [ "${1:-}" = "--relay-off" ]; then
  runuser -u "$US" -- touch "$BASE/relay.off"; pkill -u "$US" -f "node neptun-relay.mjs" 2>/dev/null || true
  echo "Wyłączono przekaźnik NEPTUN (telefony łączą się z NEPTUN bezpośrednio). Włączenie: bash install.sh --relay-on"; exit 0
fi
if [ "${1:-}" = "--relay-on" ]; then
  rm -f "$BASE/relay.off"; runuser -u "$US" -- setsid -f bash "$BASE/repo/server/run-neptun-relay.sh" </dev/null >/dev/null 2>&1
  echo "Włączono przekaźnik NEPTUN. Sprawdzenie: curl -s http://127.0.0.1:18960/egida/neptun/health"; exit 0
fi
if [ "${1:-}" = "--watchdog-cron" ]; then
  [ -f "$BASE/env" ] || die "Najpierw zrób zwykłą instalację: bash install.sh"
  grep -q '^ADMIN_CHAT_ID=' "$BASE/env" || echo "UWAGA: w $BASE/env nie ma ADMIN_CHAT_ID, więc strażnik nie będzie miał komu wysłać alarmu. Ustal numer: runuser -u egida -- bash -c 'set -a; . $BASE/env; $BASE/node/bin/node $BASE/repo/server/tg-admin-id.mjs'"
  ( crontab -u "$US" -l 2>/dev/null | grep -v '# egida_watchdog' || true; echo "*/10 * * * * bash $BASE/repo/server/run-watchdog.sh # egida_watchdog" ) | crontab -u "$US" -
  echo "Włączono strażnika (co 10 min). Podgląd: tail -n 5 $BASE/watchdog-log.txt"; exit 0
fi
if [ "${1:-}" = "--watchdog-uncron" ]; then
  ( crontab -u "$US" -l 2>/dev/null | grep -v '# egida_watchdog' || true ) | crontab -u "$US" - ; echo "Wyłączono strażnika."; exit 0
fi
if [ "${1:-}" = "--uncron" ]; then
  ( crontab -u "$US" -l 2>/dev/null | grep -v '# egida_poll' || true ) | crontab -u "$US" - ; echo "Wyłączono."; exit 0
fi

say "1/7 Sprawdzam serwer"
for c in git curl tar flock sha256sum base64; do command -v "$c" >/dev/null || die "Brak programu „$c”. Napisz mi o tym w czacie – nic nie instaluję bez Twojej wiedzy."; done
FREE_MB=$(df -Pm /opt | awk 'NR==2{print $4}')
echo "Wolne miejsce na dysku: ${FREE_MB} MB"
[ "$FREE_MB" -ge 1500 ] || die "Za mało wolnego miejsca (potrzebuję ≥1500 MB). Typer też tego potrzebuje – nie instaluję."
case "$(uname -m)" in x86_64) ARCH=x64;; aarch64) ARCH=arm64;; *) die "Nieobsługiwana architektura $(uname -m)";; esac

say "2/7 Tworzę osobnego użytkownika „$US” i folder $BASE"
id "$US" >/dev/null 2>&1 || useradd --system --create-home --home-dir "$BASE" --shell /bin/bash "$US"
mkdir -p "$BASE"; chown "$US":"$US" "$BASE"; chmod 750 "$BASE"
as() { runuser -u "$US" -- "$@"; }

say "3/7 Instaluję Node.js 22 (tylko dla EGIDY, w $BASE/node)"
if [ ! -x "$BASE/node/bin/node" ]; then
  T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
  curl -fsSL https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt -o "$T/SHA"
  F=$(grep -o "node-v22[0-9.]*-linux-$ARCH.tar.gz" "$T/SHA" | head -n1); [ -n "$F" ] || die "Nie znalazłem pliku Node 22."
  curl -fsSL "https://nodejs.org/dist/latest-v22.x/$F" -o "$T/$F"
  ( cd "$T" && grep " $F\$" SHA | sha256sum -c - ) || die "Suma kontrolna Node się nie zgadza."
  mkdir -p "$BASE/node"; tar -xzf "$T/$F" -C "$BASE/node" --strip-components=1; chown -R "$US":"$US" "$BASE/node"
fi
as "$BASE/node/bin/node" -v

say "4/7 Pobieram kod EGIDY z GitHuba (publiczny odczyt)"
if [ -d "$BASE/repo/.git" ]; then as git -C "$BASE/repo" pull --ff-only -q; else as git clone -q --depth 1 "https://github.com/$REPO.git" "$BASE/repo"; fi
[ -f "$BASE/repo/server/poll.mjs" ] || die "W repozytorium nie ma folderu server/. Wgraj najpierw najnowszą paczkę na GitHub."
( cd "$BASE/repo/server" && as env PATH="$BASE/node/bin:$PATH" npm install --omit=dev --no-audit --no-fund --silent )
( cd "$BASE/repo/server" && as env PATH="$BASE/node/bin:$PATH" node test.mjs )

say "5/7 Token do zapisu danych"
if [ ! -f "$BASE/env" ]; then
  echo "Wklej token GitHub dla repozytorium egida (nie będzie widoczny podczas wpisywania) i naciśnij Enter:"
  read -rs TOKEN </dev/tty; echo
  [ -n "$TOKEN" ] || die "Pusty token."
  umask 077
  { echo "GH_TOKEN=$TOKEN"; echo "EGIDA_REPO=$REPO"; echo "APP_URL=https://${REPO%%/*}.github.io/${REPO##*/}/";
    echo "# Telegram (włączysz później):"; echo "# TELEGRAM_BOT_TOKEN="; echo "# TELEGRAM_CHANNELS={\"mazowieckie\":\"@kanal\"}"; } > "$BASE/env"
  chown "$US":"$US" "$BASE/env"; chmod 600 "$BASE/env"
else echo "Plik $BASE/env już istnieje – zostawiam."; fi

say "6/7 Przygotowuję lokalną kopię dla gałęzi „data”"
if [ ! -d "$BASE/data-repo/.git" ]; then
  as git init -q -b data "$BASE/data-repo"
  as git -C "$BASE/data-repo" remote add origin "https://github.com/$REPO.git"
fi

say "7/7 Pierwsze pobranie z RSO (--dump) – pokazuje, jak wygląda prawdziwy plik"
( cd "$BASE/repo/server" && as env PATH="$BASE/node/bin:$PATH" node poll.mjs --dump > "$BASE/dump.txt" 2>&1 || true )
head -c 3500 "$BASE/dump.txt"; echo
echo
echo "GOTOWE. Zawartość powyżej jest też w pliku: $BASE/dump.txt"
echo "Automatyczne uruchamianie jeszcze NIE jest włączone (zrobimy to po sprawdzeniu pliku RSO)."
