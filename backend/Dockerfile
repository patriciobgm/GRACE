FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app

COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt 'gunicorn>=23,<26' tzdata

RUN groupadd --gid 10001 grace \
    && useradd --uid 10001 --gid 10001 --no-create-home grace \
    && install -d -o grace -g grace /app/media /app/staticfiles
COPY . .
COPY --chmod=755 docker/entrypoint.sh /usr/local/bin/grace-start

USER grace
EXPOSE 8000
ENTRYPOINT ["grace-start"]
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--workers", "2", "--threads", "2", "--timeout", "210"]
