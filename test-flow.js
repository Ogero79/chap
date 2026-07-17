/**
 * Automated end-to-end test script for the CHAP Healthcare Bot.
 * It starts the Express server on a test port, simulates the 4 user scenarios,
 * and asserts that the bot responds correctly.
 */

const { spawn } = require('child_process');
const http = require('http');

const TEST_PORT = 9999;
let serverProcess = null;

// Helper to make POST requests to /api/chat
function makeChatRequest(message, from, latitude = null, longitude = null) {
  return new Promise((resolve, reject) => {
    const postData = JSON.stringify({ message, from, latitude, longitude });
    
    const req = http.request({
      hostname: 'localhost',
      port: TEST_PORT,
      path: '/api/chat',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(postData)
      }
    }, (res) => {
      let data = '';
      res.on('data', (chunk) => { data += chunk; });
      res.on('end', () => {
        try {
          resolve(JSON.parse(data));
        } catch (err) {
          reject(new Error('Failed to parse response JSON: ' + data));
        }
      });
    });

    req.on('error', (err) => reject(err));
    req.write(postData);
    req.end();
  });
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function runTests() {
  console.log('🚀 Starting CHAP Web Server on test port 9999...');
  
  // Set mock environment variables
  process.env.PORT = TEST_PORT.toString();
  // Ensure we use a clean sqlite db for tests if database_url is empty
  
  serverProcess = spawn('node', ['index.js'], {
    env: { ...process.env, PORT: TEST_PORT }
  });

  serverProcess.stdout.on('data', (data) => {
    // Print logs from the server if needed
    // console.log(`[Server]: ${data}`);
  });

  serverProcess.stderr.on('data', (data) => {
    console.error(`[Server Error]: ${data}`);
  });

  // Give server 2 seconds to start and seed DB
  await sleep(2500);

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(` ✅ PASS: ${message}`);
      passed++;
    } else {
      console.error(` ❌ FAIL: ${message}`);
      failed++;
    }
  }

  try {
    console.log('\n--- Running Test Scenario 1: Antenatal Care + shared Location Pin ---');
    const user1 = 'test-user-1';
    
    // Simulate sending antenatal request along with a location pin (near Njoro hospital)
    // Njoro hospital is at -0.3298, 35.9405
    // Let's place the user slightly away: -0.33, 35.94
    const res1 = await makeChatRequest(
      "Where can I get antenatal care near me?",
      user1,
      -0.33,
      35.94
    );
    
    // Verify response contains nearest facilities, maternal care label, and maps link
    assert(res1.response.includes('Nearest Facilities for Maternal & Antenatal Care'), 'Header matches maternal care');
    assert(res1.response.includes('Njoro Sub-County Hospital'), 'Matches Njoro Hospital (closest to Njoro coordinates)');
    assert(res1.response.includes('Accepts SHA') || res1.response.includes('SHA Status'), 'Shows SHA status');
    assert(res1.response.includes('maps.google.com') || res1.response.includes('google.com/maps/dir'), 'Includes directions link');

    console.log('\n--- Running Test Scenario 2: Child fever query + "Njoro" text location ---');
    const user2 = 'test-user-2';
    
    // Step A: Fever query
    const res2a = await makeChatRequest(
      "My child has had a fever for two days",
      user2
    );
    assert(res2a.response.includes('Where in Nakuru County are you located?'), 'Prompts for location when only service is given');
    
    // Step B: Send area text "Njoro"
    const res2b = await makeChatRequest(
      "Njoro",
      user2
    );
    assert(res2b.response.includes('Nearest Facilities for Child Illness / Pediatric Care'), 'Recognizes state and resolves search');
    assert(res2b.response.includes('Njoro Sub-County Hospital'), 'Lists Njoro Hospital as nearest for Njoro area');
    assert(res2b.response.includes('~0.0 km') || res2b.response.includes('~0.1 km') || res2b.response.includes('km away'), 'Displays distance calculation');

    console.log('\n--- Running Test Scenario 3: Out-of-scope query (e.g. "I have a headache") fallback ---');
    const user3 = 'test-user-3';
    
    const res3 = await makeChatRequest(
      "I have a headache",
      user3
    );
    // Since we don't necessarily have the Gemini key configured in tests, it should fall back to welcome menu
    assert(res3.response.includes('CHAP (Community Health Access Platform)') || res3.response.includes('General Outpatient Care'), 'Falls back gracefully to welcome menu or classifies outpatient');

    console.log('\n--- Running Test Scenario 4: Emergency keyword guardrail check ---');
    const user4 = 'test-user-4';
    
    const res4 = await makeChatRequest(
      "Help, my baby is unconscious and not breathing",
      user4
    );
    assert(res4.response.includes('EMERGENCY DETECTED'), 'Identifies unconsciousness emergency');
    assert(res4.response.includes('999') || res4.response.includes('1199'), 'Tells user to call national emergency services');
    assert(!res4.response.includes('Nearest Facilities'), 'Did not output standard facility list (bypassed database query)');

    console.log('\n----------------------------------------');
    console.log(`Test Suite Completed: ${passed} Passed, ${failed} Failed`);
    console.log('----------------------------------------');

  } catch (err) {
    console.error('Test execution error:', err);
  } finally {
    if (serverProcess) {
      console.log('Stopping test server...');
      serverProcess.kill('SIGINT');
    }
    process.exit(failed > 0 ? 1 : 0);
  }
}

runTests();
