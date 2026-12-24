// Neurodivergent Learning Assistant - main popup logic

// Backend address. For local testing, change this to
// "http://localhost:5000" and reload the extension.
//const API_BASE_URL = "http://localhost:5000";
const API_BASE_URL = "https://ict620-browser-extension.onrender.com";

const NO_SELECTION_TEXT = "Select some text from the webpage.";

async function getDemoToken() {
    const result = await chrome.storage.local.get("demoAccessToken");
    return result.demoAccessToken || "";
}

// Send a request to the backend and always return readable data,
// even if the server sends back an HTML error page (for example while
// Render is waking up).
async function callBackend(path, body, token) {
    let response;

    try {
        response = await fetch(API_BASE_URL + path, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                "X-Demo-Token": token
            },
            body: JSON.stringify(body)
        });
    } catch (networkError) {
        throw new Error(
            "Cannot reach the AI service. Check your internet connection " +
            "and try again in a minute."
        );
    }

    let data = {};

    try {
        data = await response.json();
    } catch (parseError) {
        data = {};
    }

    if (!response.ok) {
        let message = data.error;

        if (!message) {
            message = response.status >= 502
                ? "The AI service is starting up. Please wait about a " +
                "minute and try again."
                : "Something went wrong (error " + response.status + ").";
        }

        const error = new Error(message);
        error.status = response.status;
        throw error;
    }

    return data;
}

document.addEventListener("DOMContentLoaded", () => {

    // First-time demo access setup
    const demoSetup = document.getElementById("demo-setup");
    const mainApp = document.getElementById("main-app");
    const demoTokenInput = document.getElementById("demo-token-input");
    const saveDemoTokenButton = document.getElementById("save-demo-token-btn");
    const demoTokenMessage = document.getElementById("demo-token-message");

    async function showCorrectScreen() {
        const token = await getDemoToken();

        demoSetup.hidden = Boolean(token);
        mainApp.hidden = !token;
    }

    async function forgetToken() {
        await chrome.storage.local.remove("demoAccessToken");
        await showCorrectScreen();
        demoTokenMessage.textContent =
            "Your demo token is no longer valid. Please enter the new token.";
    }

    saveDemoTokenButton.addEventListener("click", async () => {
        const token = demoTokenInput.value.trim();

        if (!token) {
            demoTokenMessage.textContent = "Please enter your demo token.";
            return;
        }

        saveDemoTokenButton.disabled = true;
        demoTokenMessage.textContent = "Checking demo access...";

        try {
            // Checks the token only; no AI request is made.
            await callBackend("/verify", {}, token);

            await chrome.storage.local.set({ demoAccessToken: token });

            demoTokenInput.value = "";
            demoTokenMessage.textContent = "";
            await showCorrectScreen();

        } catch (error) {
            demoTokenMessage.textContent = error.status === 401
                ? "Incorrect demo token. Please try again."
                : error.message;
        } finally {
            saveDemoTokenButton.disabled = false;
        }
    });

    showCorrectScreen();

    const selectedTextBox = document.getElementById("selected-text");
    const summariseButton = document.getElementById("summarise-btn");
    const breakdownButton = document.getElementById("breakdown-btn");
    const guidedNotesButton = document.getElementById("guided-notes-btn");
    const aiResult = document.getElementById("ai-result");
    const aiResultSection = document.getElementById("ai-result-section");
    const clearTextButton = document.getElementById("clear-text-btn");
    const aiButtons = [summariseButton, breakdownButton, guidedNotesButton];

    function displayAIResult(text) {
        aiResult.textContent = text;
        // Show the AI Result panel in the extension popup
        aiResultSection.classList.add("visible");
        // Send the result to the parent workspace when available.
        if (window.parent !== window) {
            window.parent.postMessage({
                type: "AI_RESULT",
                text: text
            }, window.location.origin);
        }
    }

    clearTextButton.addEventListener("click", async () => {
        try {
            await chrome.storage.local.remove("selectedText");

            selectedTextBox.textContent = NO_SELECTION_TEXT;
            displayAIResult("Your AI-generated result will appear here.");

            if (window.parent !== window) {
                window.parent.postMessage(
                    { type: "CLEAR_RESULT" },
                    window.location.origin
                );
            }
        } catch (error) {
            console.error("Unable to clear selected text:", error);
        }
    });

    // Load selected webpage text
    chrome.storage.local.get(["selectedText"], (result) => {
        selectedTextBox.textContent = result.selectedText || NO_SELECTION_TEXT;
    });

    // Keep the selected text up to date while the workspace stays open
    chrome.storage.onChanged.addListener((changes, area) => {
        if (area === "local" && changes.selectedText) {
            selectedTextBox.textContent =
                changes.selectedText.newValue || NO_SELECTION_TEXT;
        }
    });

    // Shared handler for the three AI features
    function setupAIButton(button, options) {
        button.addEventListener("click", async () => {
            const selectedText = selectedTextBox.textContent;

            if (!selectedText || selectedText === NO_SELECTION_TEXT) {
                displayAIResult(options.emptyMessage);
                return;
            }

            displayAIResult(options.loadingMessage + "\n\nPlease wait.");
            aiButtons.forEach((b) => { b.disabled = true; });

            try {
                const token = await getDemoToken();
                const data = await callBackend(
                    options.path,
                    { text: selectedText },
                    token
                );

                displayAIResult(
                    options.title + ":\n\n" + data[options.resultKey]
                );

            } catch (error) {
                console.error(error);

                if (error.status === 401) {
                    await forgetToken();
                    return;
                }

                displayAIResult(options.failMessage + "\n\n" + error.message);

            } finally {
                aiButtons.forEach((b) => { b.disabled = false; });
            }
        });
    }

    setupAIButton(summariseButton, {
        path: "/summarise",
        resultKey: "summary",
        title: "Text Summary",
        emptyMessage: "Please select some text from the webpage first.",
        loadingMessage: "Generating your text summary...",
        failMessage: "Unable to generate the summary."
    });

    setupAIButton(breakdownButton, {
        path: "/breakdown",
        resultKey: "breakdown",
        title: "Task Breakdown",
        emptyMessage: "Please select a task from the webpage first.",
        loadingMessage: "Breaking down your task...",
        failMessage: "Unable to process the task."
    });

    setupAIButton(guidedNotesButton, {
        path: "/guided-notes",
        resultKey: "notes",
        title: "Guided Notes",
        emptyMessage: "Please select some learning content first.",
        loadingMessage: "Generating your guided notes...",
        failMessage: "Unable to generate guided notes."
    });
});
