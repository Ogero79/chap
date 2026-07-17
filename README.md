# CHAP (Community Health Access Platform) 🏥

CHAP is a WhatsApp-based healthcare navigation chatbot designed for Nakuru County, Kenya. It helps users find the nearest appropriate healthcare facility for maternal or pediatric needs, including estimated costs, Social Health Authority (SHA) contract status, and precise Google Maps directions.

> [!IMPORTANT]
> **Safety Guardrail**: CHAP does **NOT** diagnose illnesses, prescribe medication, or provide medical advice. It only matches patient needs to physical clinics and routes them to care. In the event of a life-threatening emergency, it immediately instructs the user to call Kenya's national emergency services (999/1199).

---

## 🛠️ Tech Stack & Features

- **Backend**: Node.js + Express
- **Database Compatibility**: Dual-engine adapter supporting **PostgreSQL** in production (Neon, Supabase, Render, Railway) and zero-config **SQLite** (`node:sqlite`) locally.
- **Messaging**: Twilio WhatsApp API
- **LLM Intent Engine**: Gemini 2.5 Flash API fallback for complex natural language queries.
- **Web UI Dashboard**: A high-fidelity, dark-mode glassmorphic testing dashboard equipped with a **Live WhatsApp Chat Emulator** and a **Seeded Database Explorer** to easily demonstrate the chatbot to judges without needing a phone or active Twilio sandbox config.

---

## 📂 Project Structure

- [index.js](file:///home/ogero/Documents/dev/chap/index.js): Entry point setting up Express server, session routing, and API hooks.
- [db.js](file:///home/ogero/Documents/dev/chap/db.js): Database connection driver. Automatically creates schema and seeds 19 real Nakuru County clinics.
- [intent.js](file:///home/ogero/Documents/dev/chap/intent.js): Intent parser that evaluates emergency terms first, keyword regex rules second, and runs a Gemini LLM request third.
- [location.js](file:///home/ogero/Documents/dev/chap/location.js): Pin coordinates parser and free-text area matcher for Nakuru County.
- [distance.js](file:///home/ogero/Documents/dev/chap/distance.js): Haversine distance calculator.
- [public/index.html](file:///home/ogero/Documents/dev/chap/public/index.html): HTML/CSS/JS frontend for the visual testing emulator.
- [test-flow.js](file:///home/ogero/Documents/dev/chap/test-flow.js): E2E automation script checking the four critical evaluation criteria.

---

## 🚀 Setup & Installation

### 1. Prerequisites
Make sure you have Node.js (v22.5+ for native SQLite or any Node.js version) installed.

### 2. Install Dependencies
```bash
npm install
```

### 3. Environment Variables
Create a `.env` file in the root directory:

```env
# Server Configuration
PORT=3000

# Optional: Google Gemini API (fallback classification)
GEMINI_API_KEY=your_gemini_api_key_here

# Optional: PostgreSQL Database (defaults to local chap.db SQLite if empty)
DATABASE_URL=postgres://user:password@host:port/dbname

# Optional: Twilio Sandbox Credentials (for real phone WhatsApp integration)
TWILIO_ACCOUNT_SID=your_twilio_sid
TWILIO_AUTH_TOKEN=your_twilio_token
TWILIO_WHATSAPP_NUMBER=whatsapp:+14155238886
```

### 4. Running the App
Start the server locally:
```bash
npm start
```
By default, the server runs on [http://localhost:3000](http://localhost:3000). Opening this in your browser loads the **CHAP Hackathon Demo Dashboard**.

### 5. Running Automated Tests
To run the end-to-end tests validating all core logic and scenarios:
```bash
npm test
```
*(Runs the test suite inside `test-flow.js`)*.

---

## 📱 Twilio WhatsApp Integration

To test on a physical phone via Twilio Sandbox:
1. Expose your local port 3000 using `ngrok`:
   ```bash
   ngrok http 3000
   ```
2. Copy the public HTTPS url (`https://<hash>.ngrok-free.app`).
3. Go to the Twilio Console -> Messaging -> Try it Out -> WhatsApp Sandbox.
4. Set the **Webhook URL** for incoming messages to:
   ```
   https://<hash>.ngrok-free.app/webhook
   ```
5. Send your Sandbox keyword (e.g. `join compound-glass`) to the Twilio WhatsApp number and start chatting!

---

## 🎬 Live Demo Script (Dashboard Emulator)

If demonstrating live, use these 4 presets in the Chat Emulator:
1. **Scenario 1 (Ideal Antenatal Pin)**: Type `Where can I get antenatal care near me?` then click **"Send Location Pin"** (simulates a pin in Njoro). Note the distance calculation, SHA badge, and Google Maps directions link.
2. **Scenario 2 (Two-Step Child Fever)**: Type `My child has had a fever for two days`. Observe the bot statefully request your location. Reply with `Njoro` (text-based area resolution) and see the matches.
3. **Scenario 3 (Out-of-Scope Fallback)**: Type `I have a headache`. The bot will categorize this under general outpatient care or prompt with a graceful choice menu.
4. **Scenario 4 (Emergency Guardrail)**: Type `My baby is unconscious and not breathing!`. Observe the emergency bypass immediately trigger, providing the Red Cross / national emergency lines (999/1199).
