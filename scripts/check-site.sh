#!/usr/bin/env bash
# Checks that the live docs site answers and that its certificates are valid.
# Usage: scripts/check-site.sh [domain] [origin]
set -uo pipefail

DOMAIN="${1:-getpromptscript.dev}"
# A proxy in front of the site has its own certificate and hides an expired one
# on GitHub Pages, so the origin is checked too.
ORIGIN="${2:-mrwogu.github.io}"
MIN_DAYS=14
# pagefind-entry.json: without it the search is broken, but the build passes
PAGES=(/ /getting-started/ /playground/ /schema/config.json /pagefind/pagefind-entry.json)

failed=0
fail() {
  echo "FAIL $1"
  failed=1
}

for page in "${PAGES[@]}"; do
  url="https://${DOMAIN}${page}"
  result="$(curl --proto '=https' --silent --location --max-time 30 --retry 3 \
    --output /dev/null --write-out '%{http_code} %{size_download}' "$url")"
  read -r status size <<<"$result"
  if [[ "$status" != 200 || "$size" == 0 ]]; then
    fail "$url: HTTP $status, $size bytes"
  else
    echo "OK   $url"
  fi
done

check_certificate() {
  local host="$1" name="$1 for $DOMAIN" error end
  # curl verifies the chain, the host name and the dates
  if ! error="$(curl --proto '=https' --silent --show-error --max-time 30 --retry 3 --output /dev/null \
    --connect-to "${DOMAIN}:443:${host}:443" "https://${DOMAIN}/" 2>&1)"; then
    fail "certificate of $name: ${error%%$'\n'*}"
    return
  fi
  if ! end="$(openssl s_client -connect "${host}:443" -servername "$DOMAIN" </dev/null 2>/dev/null |
    openssl x509 -noout -enddate -checkend $((MIN_DAYS * 86400)))"; then
    fail "certificate of $name ends in less than $MIN_DAYS days: ${end%%$'\n'*}"
  else
    echo "OK   certificate of $name: ${end%%$'\n'*}"
  fi
}

check_certificate "$DOMAIN"
check_certificate "$ORIGIN"

exit "$failed"
