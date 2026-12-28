#!/bin/sh
# certbot runs this after every renewal (install it as /etc/letsencrypt/renewal-hooks/deploy/waymark-range).
# Copies the certificate of the range to where the user "range-site" can read it, and tells the arena to load it. The private
# key in /etc/letsencrypt stays readable by root alone; nginx is not touched.
# Run it once by hand after installing: sudo RENEWED_LINEAGE=/etc/letsencrypt/live/range /etc/letsencrypt/renewal-hooks/deploy/waymark-range
set -eu
LINEAGE="${ARENA_LINEAGE:-/etc/letsencrypt/live/range}"
TARGET="${ARENA_TLS_DIR:-/etc/waymark-range/tls}"
OWNER="${ARENA_TLS_OWNER:-range-site:range-site}"
RELOAD="${ARENA_RELOAD:-systemctl reload-or-restart waymark-range}"

# certbot calls every hook for every certificate on this machine; the others are none of our business.
[ "${RENEWED_LINEAGE:-}" = "$LINEAGE" ] || exit 0

# Compare the public keys directly. Stop if either input cannot be parsed.
cert_pub=$(openssl x509 -in "$LINEAGE/fullchain.pem" -noout -pubkey)
key_pub=$(openssl pkey -in "$LINEAGE/privkey.pem" -pubout)
[ -n "$cert_pub" ] && [ "$cert_pub" = "$key_pub" ] || { echo "arena: certificate and key do not belong together, nothing copied" >&2; exit 1; }

umask 077
mkdir -p "$TARGET"
chown "$OWNER" "$TARGET"
for pair in privkey.pem:key.pem fullchain.pem:cert.pem; do # the certificate last: its time is what the arena looks at
  new="$TARGET/.${pair#*:}.new"
  cat "$LINEAGE/${pair%%:*}" > "$new"
  chown "$OWNER" "$new"
  chmod 600 "$new"
  mv -f "$new" "$TARGET/${pair#*:}"
done
$RELOAD
