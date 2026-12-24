# Neurodivergent Learning Assistant – Chrome Extension

ICT620 IT Capstone Project, Murdoch University.

A Chrome extension that helps neurodivergent students with online learning content.
Select text on any webpage, then use one of three AI features:

- **Task Break Down** – splits a task into small, numbered steps
- **Summarise Text** – a short, plain-language summary
- **Guided Notes** – structured study notes with review questions

Related project: [ict620-lms](https://github.com/shuvo130/ict620-lms) (accessible LMS prototype, live at https://ict620-lms.onrender.com/).

## How it works

```
Chrome extension  --HTTPS + X-Demo-Token-->  Flask backend (Render)  -->  OpenAI API
```

- The extension (this folder) runs in Chrome and captures selected text.
- The backend (`backend/`) is hosted at https://ict620-browser-extension.onrender.com/.
  It checks the demo access token and calls OpenAI (`gpt-4o-mini`).
- The OpenAI API key lives only on the backend. It is never in the extension or this repo.

## Install the extension (no coding needed)

1. Download this repo (**Code → Download ZIP**) and extract it.
2. Open `chrome://extensions` and turn on **Developer mode**.
3. Click **Load unpacked** and select the folder that contains `manifest.json`.
4. Pin the extension, open any webpage, and select some text.
5. Click the extension icon and enter the **demo access token** (shared privately by the project team).

The first request can take up to a minute while the free Render service wakes up.

## Run the backend locally

Requires Python 3.10+.

```bash
cd backend
python -m venv .venv
# Windows
.venv\Scripts\activate
# macOS / Linux
source .venv/bin/activate

pip install -r requirements.txt
copy .env.example .env      # macOS/Linux: cp .env.example .env
# edit .env and set OPENAI_API_KEY and DEMO_ACCESS_TOKEN

python server.py            # runs on http://localhost:5000
```

To point the extension at your local backend, change `API_BASE_URL` at the top of
`popup.js` to `http://localhost:5000`, then click **Reload** on the extension card.

## Backend API

| Method | Path | Body | Returns |
|---|---|---|---|
| GET | `/` | – | health check |
| POST | `/verify` | – | `{"ok": true}` if the token is valid (no AI call) |
| POST | `/summarise` | `{"text": "..."}` | `{"summary": "..."}` |
| POST | `/breakdown` | `{"text": "..."}` | `{"breakdown": "..."}` |
| POST | `/guided-notes` | `{"text": "..."}` | `{"notes": "..."}` |

All POST routes need the header `X-Demo-Token`. Limits: 10,000 characters per request,
5 requests per minute per user.

## Deploy on Render

- Root directory: `backend`
- Build command: `pip install -r requirements.txt`
- Start command: `gunicorn server:app`
- Environment variables: `OPENAI_API_KEY`, `DEMO_ACCESS_TOKEN` (optional: `OPENAI_MODEL`)

If AI requests fail, check **Render → Logs** for a line such as
`Summary failed: AuthenticationError` (invalid API key) or `RateLimitError` (no credit).

## Security

- Never commit `.env`, API keys or the demo token. `.gitignore` already excludes `.env`.
- Selected webpage text is sent to OpenAI. Do not use it with passwords, private student
  records or other sensitive information.
- AI output can be wrong; always check it against the original material.

## Project files

| File | Purpose |
|---|---|
| `manifest.json` | Chrome extension settings (Manifest V3) |
| `content.js` | Captures selected text on webpages |
| `workspace.html/.js` | Two-panel window: main controls + AI result |
| `popup.html/.js/.css` | Main controls, demo token setup and backend calls |
| `result.html/.js` | AI result panel with copy button |
| `backend/server.py` | Flask API: token check, rate limit, OpenAI calls |
