#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
compose() { docker compose -f compose.yaml "$@"; }

case "${1:-up}" in
up)
	if [ ! -f mastodon.env ]; then
		rnd() { head -c 48 /dev/urandom | od -An -tx1 | tr -d ' \n'; }
		cat > mastodon.env <<ENV
RAILS_ENV=production
LOCAL_DOMAIN=masto.test
SINGLE_USER_MODE=false
SECRET_KEY_BASE=$(rnd)
OTP_SECRET=$(rnd)
ACTIVE_RECORD_ENCRYPTION_DETERMINISTIC_KEY=$(rnd)
ACTIVE_RECORD_ENCRYPTION_KEY_DERIVATION_SALT=$(rnd)
ACTIVE_RECORD_ENCRYPTION_PRIMARY_KEY=$(rnd)
DB_HOST=db
DB_USER=mastodon
DB_NAME=mastodon
DB_PASS=lab
REDIS_HOST=redis
ALLOWED_PRIVATE_ADDRESSES=172.16.0.0/12
SSL_CERT_FILE=/certs/bundle.pem
RAILS_LOG_LEVEL=info
ENV
	fi
	compose up -d caddy db redis certs
	compose run --rm --no-deps mastodon-web bundle exec rails db:prepare >/dev/null
	compose up -d
	until [ -n "$(compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt 2>/dev/null)" ]; do sleep 1; done
	compose exec -T caddy cat /data/caddy/pki/authorities/local/root.crt > root.crt
	echo "lab up; add to /etc/hosts: 172.30.0.10 masto.test gts.test paprika.test"
	;;
users)
	pw="Lab-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
	compose exec -T mastodon-web bin/tootctl accounts create ana --email ana@masto.test --confirmed --approve --role Owner || true
	compose exec -T mastodon-web bin/rails runner '
a = Account.find_local("ana"); u = a.user
app = Doorkeeper::Application.find_or_create_by!(name: "fedlab") { |x| x.redirect_uri = "urn:ietf:wg:oauth:2.0:oob"; x.scopes = "read write follow" }
t = Doorkeeper::AccessToken.create!(application: app, resource_owner_id: u.id, scopes: "read write follow")
puts "MASTO_TOKEN=#{t.token}"' | grep MASTO_TOKEN > tokens.env
	compose exec -T gotosocial /gotosocial/gotosocial admin account create --username bia --email bia@gts.test --password "$pw" >/dev/null 2>&1 || true
	compose exec -T gotosocial /gotosocial/gotosocial admin account confirm --username bia >/dev/null 2>&1 || true
	gts() { curl -s --noproxy '*' --cacert root.crt -c gts.jar -b gts.jar "$@"; }
	app=$(gts -X POST https://gts.test/api/v1/apps -F client_name=fedlab -F redirect_uris=urn:ietf:wg:oauth:2.0:oob -F scopes="read write follow")
	cid=$(printf '%s' "$app" | sed -E 's/.*"client_id":"([^"]+)".*/\1/')
	csec=$(printf '%s' "$app" | sed -E 's/.*"client_secret":"([^"]+)".*/\1/')
	auth="https://gts.test/oauth/authorize?client_id=$cid&redirect_uri=urn:ietf:wg:oauth:2.0:oob&response_type=code&scope=read+write+follow"
	gts -o /dev/null "$auth"
	gts -o /dev/null -X POST https://gts.test/auth/sign_in --data-urlencode username=bia@gts.test --data-urlencode "password=$pw"
	gts -o /dev/null "$auth"
	code=$(gts -o /dev/null -w '%{redirect_url}' -X POST https://gts.test/oauth/authorize -d "client_id=$cid&redirect_uri=urn:ietf:wg:oauth:2.0:oob&response_type=code&scope=read+write+follow" | sed -E 's/.*code=//')
	tok=$(gts -X POST https://gts.test/oauth/token -d "client_id=$cid&client_secret=$csec&redirect_uri=urn:ietf:wg:oauth:2.0:oob&grant_type=authorization_code&code=$code" | sed -E 's/.*"access_token":"([^"]+)".*/\1/')
	echo "GTS_TOKEN=$tok" >> tokens.env
	rm -f gts.jar
	cat tokens.env
	;;
down)
	compose down -v
	rm -f root.crt tokens.env report.json
	;;
*)
	compose "$@"
	;;
esac
