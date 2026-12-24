import os
import hmac

from flask import Flask, jsonify, request
from werkzeug.middleware.proxy_fix import ProxyFix
from openai import OpenAI

from flask_limiter import Limiter
from flask_limiter.util import get_remote_address

# Load variables from backend/.env when running locally.
# On Render, the variables come from the Environment settings instead.
try:
    from dotenv import load_dotenv
    load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))
except ImportError:
    pass

app = Flask(__name__)

# Render sits behind a proxy. Without this, every user shares the same
# IP address and the rate limit below applies to everyone together.
app.wsgi_app = ProxyFix(app.wsgi_app, x_for=1)

limiter = Limiter(
    get_remote_address,
    app=app,
    default_limits=["5 per minute"],
    storage_uri="memory://"
)
app.config["MAX_CONTENT_LENGTH"] = 20 * 1024
MAX_TEXT_LENGTH = 10000
MODEL = os.environ.get("OPENAI_MODEL", "gpt-4o-mini")

DEMO_ACCESS_TOKEN = os.environ.get("DEMO_ACCESS_TOKEN")

# Created on first use, so the server still starts (and reports a clear
# error) when OPENAI_API_KEY is missing.
_client = None


def get_client():
    global _client
    if _client is None:
        _client = OpenAI()
    return _client


PROTECTED_PATHS = ("/summarise", "/breakdown", "/guided-notes", "/verify")


@app.before_request
def check_access_token():
    if request.path not in PROTECTED_PATHS:
        return

    if not DEMO_ACCESS_TOKEN:
        return jsonify({
            "error": "Backend authentication is not configured."
        }), 503

    provided_token = request.headers.get("X-Demo-Token", "")

    if not hmac.compare_digest(provided_token, DEMO_ACCESS_TOKEN):
        return jsonify({
            "error": "Unauthorized request."
        }), 401


# Always answer with JSON so the extension can show a readable message
# instead of an "Unexpected token" error.
@app.errorhandler(404)
def not_found(_error):
    return jsonify({"error": "Endpoint not found."}), 404


@app.errorhandler(413)
def too_large(_error):
    return jsonify({
        "error": "Selected text is too long. Maximum 10,000 characters."
    }), 413


@app.errorhandler(429)
def rate_limited(_error):
    return jsonify({
        "error": "Too many requests. Please wait a minute and try again."
    }), 429


@app.route("/")
@limiter.exempt
def home():
    return jsonify({
        "message": "ICT620 AI backend is running"
    })


@app.route("/verify", methods=["POST"])
def verify():
    # Checks the demo token only. Does not call OpenAI, so it costs nothing.
    return jsonify({"ok": True})


def read_selected_text(missing_message):
    data = request.get_json(silent=True)

    if not data or not data.get("text"):
        return None, (jsonify({"error": missing_message}), 400)

    selected_text = data.get("text")

    if not isinstance(selected_text, str):
        return None, (jsonify({"error": "Text must be a string."}), 400)

    if len(selected_text) > MAX_TEXT_LENGTH:
        return None, (jsonify({
            "error": "Selected text is too long. Maximum 10,000 characters."
        }), 400)

    return selected_text, None


def run_ai_task(instructions, selected_text, result_key, task_name):
    try:
        response = get_client().responses.create(
            model=MODEL,
            instructions=instructions,
            input=selected_text
        )

        return jsonify({result_key: response.output_text})

    except Exception as error:
        # Shows in Render > Logs, e.g. "Summary failed: AuthenticationError"
        print(f"{task_name} failed: {type(error).__name__}", flush=True)

        return jsonify({
            "error": f"AI {task_name.lower()} failed. Please try again later."
        }), 500


SUMMARY_INSTRUCTIONS = (
    "You are an AI learning assistant supporting "
    "neurodivergent university students. "
    "Summarise the provided learning content in clear, "
    "simple language. Use short sentences and bullet points. "
    "Highlight key concepts and preserve important facts. "
    "Do not invent information. "
    "Use plain text only. Do not use Markdown symbols such as "
    "#, **, or backticks. Use clear headings and short bullet points."
)

BREAKDOWN_INSTRUCTIONS = (
    "You are an AI learning assistant supporting "
    "neurodivergent university students. "
    "Break the provided task into clear, manageable steps. "
    "Use simple language and numbered instructions. "
    "Make each step specific to the actual task. "
    "Avoid overwhelming the student with unnecessary details. "
    "Do not invent assignment requirements. "
    "Use plain text only. Do not use Markdown symbols such as "
    "#, **, or backticks. "
    "Present the task as a clear numbered list. "
    "Keep each step short, specific, and easy to follow."
)

GUIDED_NOTES_INSTRUCTIONS = (
    "You are an AI learning assistant designed to support "
    "neurodivergent university students. "
    "Generate structured guided notes from the provided "
    "educational content. "
    "Use clear, simple language and short sentences. "
    "Organise the notes using these sections:\n"
    "1. Topic Overview\n"
    "2. Key Concepts\n"
    "3. Important Details\n"
    "4. Guiding Questions\n"
    "5. Quick Review\n"
    "Include questions that help students actively engage "
    "with the material and check their understanding. "
    "Keep the notes concise and easy to scan. "
    "Do not invent facts that are not supported by the text. "
    "Use plain text only. Do not use Markdown symbols such as "
    "#, **, or backticks. Use clear headings, numbered lists, "
    "and short bullet points."
)


@app.route("/summarise", methods=["POST"])
def summarise():
    text, error = read_selected_text("No text was provided.")
    if error:
        return error
    return run_ai_task(SUMMARY_INSTRUCTIONS, text, "summary", "Summary")


@app.route("/breakdown", methods=["POST"])
def breakdown():
    text, error = read_selected_text("No task was provided.")
    if error:
        return error
    return run_ai_task(BREAKDOWN_INSTRUCTIONS, text, "breakdown",
                       "Task breakdown")


@app.route("/guided-notes", methods=["POST"])
def guided_notes():
    text, error = read_selected_text("No learning content was provided.")
    if error:
        return error
    return run_ai_task(GUIDED_NOTES_INSTRUCTIONS, text, "notes",
                       "Guided notes")


if __name__ == "__main__":
    app.run(debug=False, port=int(os.environ.get("PORT", 5000)))
