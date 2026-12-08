FROM python:3.11-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=7860 \
    DB_PATH=/data/chat.db \
    OPENCHAT_STATIC_DIR=/home/user/app/public/assets/aistudio

RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates ffmpeg \
    && rm -rf /var/lib/apt/lists/* \
    && useradd --create-home --uid 1000 user \
    && mkdir -p /data \
    && chmod 777 /data

ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH
WORKDIR /home/user/app

COPY --chown=user:user requirements.txt ./requirements.txt
USER user
RUN python -m pip install --user --no-cache-dir -r requirements.txt

COPY --chown=user:user app.py backup.py ./
COPY --chown=user:user public/ ./public/

EXPOSE 7860
CMD ["uvicorn", "app:app", "--host", "0.0.0.0", "--port", "7860"]
