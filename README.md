---
title: OpenChat
emoji: 💬
colorFrom: blue
colorTo: purple
sdk: docker
app_port: 7860
---

# OpenChat on Hugging Face Spaces

This Docker Space runs the FastAPI service in `app.py` on port `7860`. The GitHub Actions workflow deploys every commit pushed to the `main` branch to the Hugging Face Space and Hugging Face rebuilds and restarts the Space from that update.

## Create the Space

1. Create a Hugging Face Space and choose the **Docker** SDK.
2. Attach persistent storage mounted at `/data` before opening the app to users. OpenChat stores its SQLite database and uploaded content under this path. Without persistent storage, Space restarts can erase account and chat data.
3. In the Space’s **Settings → Variables and secrets**, add the environment variables your deployment needs. Put credentials in **Secrets**; never commit `.env` or paste keys into this README. For example, configure the reCAPTCHA site and secret keys if captcha is enabled, and `OPENAI_API_KEY` if you use AI features.

## Deploy every pushed commit

The workflow is `.github/workflows/deploy-huggingface.yml`. It syncs the app files to the Space on every push to `main`; a manual run is also available under GitHub **Actions → Deploy OpenChat to Hugging Face → Run workflow**.

In the GitHub repository settings:

1. Add a repository **variable** named `HF_SPACE_ID`, with the Space ID in `owner/space-name` form.
2. Add a repository **secret** named `HF_TOKEN`, using a Hugging Face token with write access to that Space.
3. Commit and push to `main`. Check the GitHub Actions run for sync status, then check the Space’s **Logs** for build and startup status.

Local commits do not deploy until they are pushed to GitHub. The workflow syncs only `Dockerfile`, `README.md`, `requirements.txt`, `app.py`, `backup.py`, and `public/`; it deliberately leaves local account databases, credentials, avatars, and uploads out of the deployment upload set.

## Run locally

```bash
python -m pip install -r requirements.txt
uvicorn app:app --host 0.0.0.0 --port 7860
```

For local development, the app uses `chat.db` when `/data` is not present. On Hugging Face, `DB_PATH=/data/chat.db` keeps the database in the mounted persistent storage.
