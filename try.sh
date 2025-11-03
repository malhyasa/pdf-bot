#!/bin/bash

# --- Configuration ---
PROMPT_FILE="prompt_openai.txt" # Ensure this file contains the latest prompt
PDF_API_ENDPOINT="http://localhost:3000/mock-assistant/fill"
OPENAI_API_ENDPOINT="https://api.openai.com/v1/chat/completions"

# --- API KEY ---
# IMPORTANT: Replace sk-YourKeyHere with your actual OpenAI API key
OPENAI_API_KEY="ENTER KEY"
# --- End Configuration ---

# --- Pre-run Checks ---
command_exists() {
  command -v "$1" >/dev/null 2>&1
}

if [ -z "$OPENAI_API_KEY" ] || [ "$OPENAI_API_KEY" == "sk-YourKeyHere" ]; then
  echo "Error: OPENAI_API_KEY is not set correctly in the script."
  echo "Please edit the 'try.sh' file and add your real key."
  exit 1
fi
if ! command_exists curl; then echo "Error: curl not found"; exit 1; fi
if ! command_exists jq; then echo "Error: jq not found. Please run: brew install jq"; exit 1; fi
if [ ! -f "$PROMPT_FILE" ]; then echo "Error: Prompt file '$PROMPT_FILE' not found"; exit 1; fi
if [ -z "$1" ]; then
  echo "Usage: ./try.sh \"<your unstructured claim text in quotes>\""
  exit 1
fi
# --- End Pre-run Checks ---


# --- Main Execution ---
USER_PROMPT="$1"
SYSTEM_PROMPT=$(cat "$PROMPT_FILE")

echo "Communicating with OpenAI to generate JSON..."

# 1. Create the JSON payload for the OpenAI API
OPENAI_PAYLOAD=$(jq -n \
  --arg system_prompt "$SYSTEM_PROMPT" \
  --arg user_prompt "$USER_PROMPT" \
  '{
    "model": "gpt-4.1",
    "response_format": { "type": "json_object" },
    "messages": [
      {
        "role": "system",
        "content": $system_prompt
      },
      {
        "role": "user",
        "content": $user_prompt
      }
    ]
  }')

# 2. Call OpenAI API and save the *full* response
API_RESPONSE=$(curl -s "$OPENAI_API_ENDPOINT" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer $OPENAI_API_KEY" \
  -d "$OPENAI_PAYLOAD")

# 3. Extract *only* the JSON content from the response
GENERATED_JSON=$(echo "$API_RESPONSE" | jq -r '.choices[0].message.content')

# 4. Check if the extracted JSON is valid
if [ -z "$GENERATED_JSON" ] || [ "$GENERATED_JSON" == "null" ]; then
  echo "Error: OpenAI API did not return valid JSON."
  echo "Full response from OpenAI:"
  echo "$API_RESPONSE"
  exit 1
fi

echo "JSON generated. Sending to PDF bot..."

# 5. Pipe the clean JSON to your PDF bot
# The -s (silent) flag on curl means it will only output the final server response
echo "$GENERATED_JSON" | curl -s \
  -X POST "$PDF_API_ENDPOINT" \
  -H "Content-Type: application/json" \
  -d @-

echo ""
echo "Done."
# --- END OF SCRIPT ---
