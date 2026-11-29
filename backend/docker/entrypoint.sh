#!/bin/sh
set -eu

python manage.py migrate --noinput
python manage.py collectstatic --noinput

if [ "${GRACE_SEED_DEMO:-0}" = "1" ]; then
    python manage.py shell -c 'from django.contrib.auth import get_user_model; from django.core.management import call_command; users = get_user_model().objects; users.exists() or call_command("seed_demo")'
fi

exec "$@"
