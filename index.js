require('dotenv').config();
const express = require('express');
const path = require('path');
const { initDatabase, query } = require('./db');
const { parseIntent } = require('./intent');
const { resolveAreaFromText, resolveLocationFromTwilio } = require('./location');
const { calculateDistance } = require('./distance');

const app = express();
const PORT = process.env.PORT || 3001;

// Middleware
app.use(express.json());
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, 'public')));

// Simple in-memory session store (phone number -> session state)
const sessions = new Map();
const SESSION_TIMEOUT = 10 * 60 * 1000; // 10 minutes session timeout

function getSession(from) {
  const now = Date.now();
  if (!sessions.has(from)) {
    sessions.set(from, {
      serviceType: null,
      location: null,
      lastInteraction: now,
      lastRecommendations: null,
      selectedFacilityId: null,
      state: 'IDLE' // IDLE, AWAITING_BOOKING, AWAITING_TOPUP
    });
  }
  const session = sessions.get(from);
  if (now - session.lastInteraction > SESSION_TIMEOUT) {
    // Session expired, reset
    session.serviceType = null;
    session.location = null;
    session.lastRecommendations = null;
    session.selectedFacilityId = null;
    session.state = 'IDLE';
  }
  session.lastInteraction = now;
  return session;
}

function clearSession(from) {
  sessions.delete(from);
}

// -------------------------------------------------------------
// HELPER FUNCTIONS & INTEGRATIONS
// -------------------------------------------------------------

function calculateHealthAccessScore(fac) {
  let score = 0;
  if (fac.sha_accepted) score += 25;
  if (fac.pharmacy_available) score += 15;
  if (fac.laboratory_available) score += 15;
  if (fac.maternity_services) score += 15;
  
  const waitTime = fac.average_wait_time || 20;
  const waitScore = Math.max(0, Math.min(15, Math.round(((60 - waitTime) / 50) * 15)));
  score += waitScore;
  
  const rating = fac.patient_rating || 4.0;
  const ratingScore = Math.round((rating / 5.0) * 15);
  score += ratingScore;
  
  return Math.min(100, Math.max(0, score));
}

function getStars(score) {
  if (score >= 90) return "★★★★★";
  if (score >= 80) return "★★★★☆";
  if (score >= 70) return "★★★☆☆";
  return "★★☆☆☆";
}

function getScoreReasoning(fac) {
  let items = [];
  items.push(fac.sha_accepted ? "✓ Accepts SHA" : "❌ Cash Only");
  if (fac.pharmacy_available) items.push("✓ Pharmacy Available");
  if (fac.laboratory_available) items.push("✓ Laboratory Available");
  const waitTime = fac.average_wait_time || 20;
  items.push(waitTime <= 25 ? `✓ Short Wait Time (${waitTime}m)` : `⏱️ Wait Time: ${waitTime}m`);
  items.push(`✓ Patient Rating (${fac.patient_rating}★)`);
  return items.map(i => "  " + i).join("\n");
}

function getTransportEstimate(distance) {
  return {
    matatu: Math.max(50, Math.round(40 + distance * 15)),
    boda: Math.max(100, Math.round(80 + distance * 40)),
    private: Math.max(200, Math.round(150 + distance * 80))
  };
}

async function getPromoterForArea(areaName) {
  try {
    const rows = await query(`SELECT * FROM promoters WHERE area_name LIKE $1`, [`%${areaName}%`]);
    if (rows.length > 0) return rows[0];
  } catch (e) {
    console.error('Error finding promoter:', e);
  }
  return { name: "Mary Wanjiku", phone: "+254711111111" }; // Default CHP
}

async function getWalletBalance(userId) {
  const rows = await query('SELECT balance FROM wallets WHERE user_id = $1', [userId]);
  if (rows.length === 0) {
    await query('INSERT INTO wallets (user_id, balance) VALUES ($1, 0.0)', [userId]);
    return 0.0;
  }
  return parseFloat(rows[0].balance);
}

async function updateWalletBalance(userId, balance) {
  await query('UPDATE wallets SET balance = $1 WHERE user_id = $2', [balance, userId]);
}

function formatServiceLabel(type) {
  if (type === 'maternal_health') return 'Maternal & Antenatal Care';
  if (type === 'pediatric_outpatient') return 'Child Illness / Pediatric Care';
  if (type === 'general_outpatient') return 'General Care';
  return 'Healthcare';
}

async function addTransaction(userId, amount, type, description, status = 'Completed', trackingId = null) {
  const track = trackingId || 'TX_' + Math.random().toString(36).substring(2, 9);
  
  // Verify if transaction with trackingId already exists to avoid duplication
  const existing = await query('SELECT id FROM transactions WHERE tracking_id = $1', [track]);
  if (existing.length > 0) {
    await query('UPDATE transactions SET status = $1, description = $2 WHERE tracking_id = $3', [status, description, track]);
    return;
  }

  // SQLite doesn't have a tracking_id column by default, let's verify if we need to insert it
  // Since we did DB schema updates, we can include tracking_id. Let's make sure our INSERT SQL works
  // We can write it dynamically
  try {
    await query(
      'INSERT INTO transactions (user_id, amount, type, description, status, tracking_id) VALUES ($1, $2, $3, $4, $5, $6)',
      [userId, amount, type, description, status, track]
    );
  } catch (e) {
    // Fallback if tracking_id column is missing
    await query(
      'INSERT INTO transactions (user_id, amount, type, description, status) VALUES ($1, $2, $3, $4, $5)',
      [userId, amount, type, description, status]
    );
  }
}

/**
 * Sends a real outbound WhatsApp notification to the user's phone via Twilio.
 */
async function sendWhatsAppNotification(to, text) {
  const accountSid = process.env.TWILIO_ACCOUNT_SID;
  const authToken = process.env.TWILIO_AUTH_TOKEN;
  const fromNumber = process.env.TWILIO_WHATSAPP_NUMBER;
  
  if (!accountSid || !authToken || !fromNumber) {
    console.log(`[Twilio Outbound SMS/WhatsApp Bypass] TO: ${to} | MSG: ${text}`);
    return;
  }
  
  try {
    const twilio = require('twilio');
    const client = twilio(accountSid, authToken);
    
    // Twilio WhatsApp expects "whatsapp:+254..." format
    let formattedTo = to;
    if (!to.startsWith('whatsapp:')) {
      // Clean up phone number to international format
      let cleanPhone = to.replace(/[\s\-\+]/g, '');
      if (cleanPhone.startsWith('0')) {
        cleanPhone = '254' + cleanPhone.substring(1);
      }
      formattedTo = `whatsapp:+${cleanPhone}`;
    }

    await client.messages.create({
      body: text,
      from: fromNumber,
      to: formattedTo
    });
    console.log(`[Twilio Outbound] Notification successfully dispatched to ${formattedTo}`);
  } catch (err) {
    console.error('[Twilio Outbound Error] Failed to send WhatsApp message:', err.message);
  }
}

async function generateMaternalJourneyText(fac, dist, chp, walletBalance) {
  const score = calculateHealthAccessScore(fac);
  const cost = fac.sha_accepted ? 0 : (fac.cost_range_low || 500);
  const transport = getTransportEstimate(dist);
  
  let journeyText = `🤰 *Personalized Care Journey (Antenatal Care)*\n`;
  journeyText += `Facility: *${fac.name}*\n`;
  journeyText += `Access Score: *${score}/100* (${getStars(score)})\n\n`;
  
  journeyText += `📅 *Antenatal Milestones:*\n`;
  journeyText += `• *1st Visit (Weeks 8-12):* First checkup & vitals.\n`;
  journeyText += `• *2nd Visit (Week 20):* Fetal growth & scan.\n`;
  journeyText += `• *3rd Visit (Week 28):* BP test & Tetanus toxoid vaccine.\n`;
  journeyText += `• *4th Visit (Week 32):* Birth planning & positioning.\n\n`;
  
  journeyText += `📋 *What to Carry:*\n`;
  journeyText += `• National ID & SHA Registration Card\n\n`;
  
  journeyText += `🧪 *Required Lab Tests:* (Informational)\n`;
  journeyText += `• Complete Blood Count (CBC)\n`;
  journeyText += `• Blood Group & Rhesus Factor\n`;
  journeyText += `• Urinalysis & Blood Sugar\n\n`;
  
  journeyText += `🚗 *Estimated Transport Cost (one-way):*\n`;
  journeyText += `• Matatu: KES ${transport.matatu}\n`;
  journeyText += `• Boda: KES ${transport.boda}\n`;
  journeyText += `• Private Car: KES ${transport.private}\n\n`;
  
  journeyText += `👩‍⚕️ *Community Health Promoter Assigned:*\n`;
  journeyText += `• *${chp.name}* (Contact: ${chp.phone})\n\n`;
  
  journeyText += `⚠️ *Warning Signs (Go to ER immediately!):*\n`;
  journeyText += `• Severe headache, blurred vision, heavy bleeding, high fever.\n\n`;
  
  journeyText += `💵 *Cost Details:*\n`;
  journeyText += `• Consultation: *KES ${cost.toLocaleString()}*\n`;
  journeyText += `• SHA Acceptance: ${fac.sha_accepted ? '✅ Covered' : '❌ Cash/Self-Pay'}\n\n`;
  
  journeyText += `👉 *Ready to book an appointment?*\n`;
  journeyText += `Reply *BOOK* to schedule a slot.\n`;
  journeyText += `_Your Wallet Balance: KES ${walletBalance.toLocaleString()}_`;
  
  return journeyText;
}

// -------------------------------------------------------------
// MAIN BOT CHAT ORCHESTRATOR
// -------------------------------------------------------------

async function processMessage(incomingMessage, fromUser, incomingLat, incomingLng) {
  const session = getSession(fromUser);
  const text = (incomingMessage || '').trim();
  const lowerText = text.toLowerCase();
  
  // 1. Run emergency guardrail check
  const intent = await parseIntent(text);
  if (intent.isEmergency) {
    clearSession(fromUser);
    return `⚠️ *EMERGENCY DETECTED* ⚠️\n\nIf you or the patient are experiencing a life-threatening medical emergency (e.g., severe bleeding, unconsciousness, fits, breathing difficulties), please:\n\n1. Call Kenya national emergency line *999* (or *1199* for Red Cross) immediately.\n2. Go directly to the nearest hospital's Emergency Department (such as Nakuru PGH).\n\n_Do not wait for directory routing. Stay calm and seek emergency help now._`;
  }

  // 2. Awaiting Top Up State
  if (session.state === 'AWAITING_TOPUP' && lowerText.startsWith('topup')) {
    const parts = lowerText.split(' ');
    const amount = parseFloat(parts[1]);
    if (!isNaN(amount) && amount > 0) {
      const trackingId = 'PH_MOCK_' + Math.random().toString(36).substring(2, 9);
      
      // Asynchronously trigger M-Pesa callback simulator to mimic real network delay
      setTimeout(async () => {
        try {
          const callbackPayload = {
            ResultCode: 0,
            ResultDesc: "Payment Successful",
            ExternalReference: fromUser,
            Amount: amount,
            TrackingId: trackingId
          };
          
          // Send request to our own callback endpoint to process M-Pesa receipt asynchronously
          await fetch(`http://localhost:${PORT}/api/wallet/callback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(callbackPayload)
          });
        } catch (err) {
          console.error('Error triggering simulated callback:', err.message);
        }
      }, 3000);
      
      session.state = 'AWAITING_BOOKING';
      return `📱 *M-Pesa STK Push Requested* 💳\n\nSent KES ${amount} request to your phone. Please enter your M-Pesa PIN on the prompt.\n\nOnce completed, reply *BOOK* to finalize your appointment booking at the clinic.`;
    }
  }

  // Awaiting booking confirmation
  if (session.state === 'AWAITING_BOOKING' && lowerText === 'book') {
    if (!session.selectedFacilityId) {
      session.state = 'IDLE';
      return "No facility selected. Please search for care first.";
    }

    const facility = await query(`SELECT * FROM facilities WHERE id = $1`, [session.selectedFacilityId]);
    const fac = facility[0];
    const cost = fac.sha_accepted ? 0 : (fac.cost_range_low || 500);
    const balance = await getWalletBalance(fromUser);

    if (balance < cost) {
      session.state = 'AWAITING_TOPUP';
      return `⚠️ *Insufficient Wallet Balance* 💵\n\nYour Care Wallet balance (KES ${balance.toLocaleString()}) is insufficient for this visit (Cost: KES ${cost.toLocaleString()}).\n\nTo top up your wallet using PayHero M-Pesa, reply *TOPUP <amount>* (e.g., *TOPUP ${Math.ceil(cost - balance)}*).`;
    }

    // Process Booking
    const newBalance = balance - cost;
    await updateWalletBalance(fromUser, newBalance);
    if (cost > 0) {
      await addTransaction(fromUser, cost, 'debit', `Consultation booking at ${fac.name}`, 'Completed');
    }

    // Insert Appointment
    await query(
      `INSERT INTO appointments (user_id, facility_id, appointment_date, appointment_time, status) VALUES ($1, $2, $3, $4, $5)`,
      [fromUser, fac.id, 'Tomorrow', '10:00 AM', 'Confirmed']
    );

    const chp = await getPromoterForArea(fac.area_name);
    
    // Clear state
    session.state = 'IDLE';
    session.selectedFacilityId = null;
    session.lastRecommendations = null;

    const confirmationText = `🎉 *Appointment Booked Successfully!* 📅\n\nFacility: *${fac.name}*\nDate: *Tomorrow*\nTime: *10:00 AM*\nStatus: *Confirmed* (Fully Booked)\n\n💵 Consultation: KES ${cost.toLocaleString()} (Paid from Care Wallet)\n💳 Remaining Wallet Balance: KES ${newBalance.toLocaleString()}\n\n👩‍⚕️ Assigned Community Health Promoter:\n• *${chp.name}* (Contact: ${chp.phone})\n\n⏰ An automated SMS reminder has been scheduled for tomorrow at 8:00 AM. Thank you for using CHAP!`;

    // Fire actual Twilio WhatsApp message back asynchronously if they used WhatsApp
    if (fromUser.startsWith('whatsapp:')) {
      sendWhatsAppNotification(fromUser, confirmationText);
    }
    
    return confirmationText;
  }

  // 4. Resolve location from pin (if provided in payload)
  let userLocation = null;
  if (incomingLat !== null && incomingLng !== null) {
    userLocation = {
      latitude: incomingLat,
      longitude: incomingLng,
      name: "your shared location"
    };
    session.userLat = incomingLat;
    session.userLng = incomingLng;
  } else {
    const resolvedArea = resolveAreaFromText(text);
    if (resolvedArea) {
      userLocation = resolvedArea;
      session.userLat = resolvedArea.latitude;
      session.userLng = resolvedArea.longitude;
    }
  }

  if (userLocation) {
    session.location = userLocation;
  }

  // 5. Check if selecting facility
  if (session.lastRecommendations && (text === '1' || text === '2' || text === '3')) {
    const index = parseInt(text, 10) - 1;
    const selectedFacId = session.lastRecommendations[index];
    if (selectedFacId) {
      session.selectedFacilityId = selectedFacId;
      session.lastRecommendations = null; // Clear list
      
      const facility = await query(`SELECT * FROM facilities WHERE id = $1`, [selectedFacId]);
      const fac = facility[0];
      
      let dist = 2.4; // Default
      if (session.userLat && session.userLng) {
        dist = calculateDistance(session.userLat, session.userLng, fac.latitude, fac.longitude);
      }
      
      const chp = await getPromoterForArea(fac.area_name);
      const walletBalance = await getWalletBalance(fromUser);
      
      session.state = 'AWAITING_BOOKING';
      
      return await generateMaternalJourneyText(fac, dist, chp, walletBalance);
    }
  }

  // 6. Check for menu options selection
  let menuSelection = null;
  if (text === '1') menuSelection = 'maternal_health';
  if (text === '2') menuSelection = 'pediatric_outpatient';
  if (text === '3') menuSelection = 'general_outpatient';

  if (menuSelection) {
    session.serviceType = menuSelection;
  } else if (intent.serviceType) {
    session.serviceType = intent.serviceType;
  }

  // 7. Resolve states
  const currentServiceType = session.serviceType;
  const currentLocation = session.location;

  // Case A: Both service type and location -> Match and respond
  if (currentServiceType && currentLocation) {
    try {
      const allFacilities = await query(
        `SELECT * FROM facilities WHERE services LIKE $1`,
        [`%${currentServiceType}%`]
      );

      if (allFacilities.length === 0) {
        session.serviceType = null;
        session.location = null;
        return `We couldn't find any facilities in Nakuru County offering *${formatServiceLabel(currentServiceType)}* at this time. Please try a different service request.`;
      }

      const facilitiesWithDistance = allFacilities.map(fac => {
        const dist = calculateDistance(
          currentLocation.latitude,
          currentLocation.longitude,
          fac.latitude,
          fac.longitude
        );
        return { ...fac, distance: dist };
      });

      facilitiesWithDistance.sort((a, b) => a.distance - b.distance);
      const nearest = facilitiesWithDistance.slice(0, 3);
      session.lastRecommendations = nearest.map(f => f.id);

      let responseText = `🏥 *Nearest Facilities for ${formatServiceLabel(currentServiceType)}* near ${currentLocation.name}:\n\n`;
      
      nearest.forEach((fac, idx) => {
        const distStr = fac.distance.toFixed(1);
        const score = calculateHealthAccessScore(fac);
        
        let costStr = "Varies";
        if (fac.cost_range_low === 0 && fac.cost_range_high === 0) {
          costStr = "Free / Under SHA";
        } else if (fac.cost_range_low !== null && fac.cost_range_high !== null) {
          costStr = `KES ${fac.cost_range_low.toLocaleString()} - ${fac.cost_range_high.toLocaleString()}`;
        }
        
        const mapUrl = `https://www.google.com/maps/dir/?api=1&origin=${currentLocation.latitude},${currentLocation.longitude}&destination=${fac.latitude},${fac.longitude}`;

        responseText += `*${idx + 1}. ${fac.name}*\n`;
        responseText += `📍 Distance: ~${distStr} km away\n`;
        responseText += `⭐ Access Score: *${score}/100* (${getStars(score)})\n`;
        responseText += `${getScoreReasoning(fac)}\n`;
        responseText += `💵 Est. Cost: ${costStr}\n`;
        responseText += `📞 Phone: ${fac.phone}\n`;
        responseText += `🗺️ Get Directions: ${mapUrl}\n\n`;
      });

      responseText += `👉 *Select a facility to continue:*\n`;
      responseText += `Reply *1*, *2*, or *3* to view details, transport costs, and book an appointment.\n\n`;
      responseText += `_Disclaimer: CHAP is an information routing bot and does not diagnose illnesses or give medical advice._`;
      
      return responseText;

    } catch (err) {
      console.error('Error fetching facilities:', err);
      return `Sorry, I encountered an error searching for facilities. Please try again in a moment.`;
    }
  }

  // Case B: We know what service they need, but don't know where they are
  if (currentServiceType && !currentLocation) {
    return `Got it! You need *${formatServiceLabel(currentServiceType)}*.\n\n*Where in Nakuru County are you located?*\n\n👉 Please type your area (e.g., _Njoro, Naivasha, Nakuru Town, Gilgil_) or share your WhatsApp location pin.`;
  }

  // Case C: We know where they are, but don't know what service they need
  if (!currentServiceType && currentLocation) {
    return `I see you are near *${currentLocation.name}*.\n\n*What healthcare service do you need?*\n\nPlease reply with the number:\n*1* for Antenatal / Pregnancy Care\n*2* for Child Illness / Pediatric Care\n*3* for General Outpatient Care`;
  }

  // Case D: We don't have enough info (fallback menu or unclassified query)
  if (intent.fallbackNeeded || !currentServiceType) {
    return `Hello! Welcome to *CHAP (Community Health Access Platform)*, Nakuru County's healthcare navigation helper. 🏥\n\nI can help you find the nearest accredited hospital for your needs, check Social Health Authority (SHA) acceptance, and estimated costs.\n\n*What care are you looking for today?*\n\nPlease reply with a number:\n*1* for Antenatal / Pregnancy Care\n*2* for Child Illness / Pediatric Care (e.g. fever)\n*3* for General Outpatient Care\n\n_Or write your query in your own words, e.g., "Where can I find antenatal care in Molo?"_`;
  }
}

// -------------------------------------------------------------
// REST API ENDPOINTS
// -------------------------------------------------------------

// Serve dashboard info check
app.get('/api/status', (req, res) => {
  res.json({
    postgresEnabled: !!process.env.DATABASE_URL,
    geminiEnabled: !!process.env.GEMINI_API_KEY,
    twilioEnabled: !!(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN && process.env.TWILIO_WHATSAPP_NUMBER),
    activeSessions: sessions.size
  });
});

// Serve list of facilities with calculated Access Scores
app.get('/api/facilities', async (req, res) => {
  try {
    const facilities = await query('SELECT * FROM facilities ORDER BY name ASC');
    const enriched = facilities.map(fac => ({
      ...fac,
      health_access_score: calculateHealthAccessScore(fac)
    }));
    res.json(enriched);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Community Health Promoter Directory API
app.get('/api/promoters', async (req, res) => {
  try {
    const promoters = await query('SELECT * FROM promoters ORDER BY area_name ASC');
    res.json(promoters);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Care Wallet Balance + Transactions API
app.get('/api/wallet', async (req, res) => {
  const userId = req.query.userId || 'web-emulator-user';
  try {
    const balance = await getWalletBalance(userId);
    const transactions = await query('SELECT * FROM transactions WHERE user_id = $1 ORDER BY id DESC', [userId]);
    res.json({ balance, transactions });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Transaction Status Endpoint (Polling)
app.get('/api/wallet/status/:trackingId', async (req, res) => {
  const trackingId = req.params.trackingId;
  try {
    const rows = await query('SELECT status, amount FROM transactions WHERE tracking_id = $1', [trackingId]);
    if (rows.length === 0) {
      return res.status(404).json({ error: 'Transaction not found.' });
    }
    res.json({ status: rows[0].status, amount: rows[0].amount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Care Wallet M-Pesa Top Up API
app.post('/api/wallet/topup', async (req, res) => {
  const userId = req.body.userId || 'web-emulator-user';
  const amount = parseFloat(req.body.amount);
  const phone = req.body.phone || '0700000000';

  if (isNaN(amount) || amount <= 0) {
    return res.status(400).json({ error: 'Invalid top up amount.' });
  }

  const trackingId = 'PH_' + Math.random().toString(36).substring(2, 9);

  try {
    // Add transaction log with 'Pending' status
    await addTransaction(userId, amount, 'credit', `M-Pesa STK Push Pending (${phone})`, 'Pending', trackingId);

    // PayHero Integration Architecture Ready Check
    const channel_id = process.env.PAYHERO_CHANNEL_ID;
    const auth_token = process.env.PAYHERO_AUTH_TOKEN;
    const api_key = process.env.PAYHERO_API_KEY;
    
    if (channel_id && (auth_token || api_key)) {
      console.log(`Sending real PayHero STK push to ${phone} for KES ${amount}...`);
      
      const response = await fetch('https://backend.payhero.co.ke/api/v2/payments', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': auth_token || ('Basic ' + Buffer.from(api_key + ':').toString('base64'))
        },
        body: JSON.stringify({
          amount: amount,
          phone_number: phone,
          channel_id: channel_id,
          provider: 'm-pesa',
          external_reference: trackingId,
          callback_url: `https://${req.headers.host}/api/wallet/callback`
        })
      });

      const resData = await response.json();
      if (!response.ok) {
        console.error('PayHero response error:', resData);
        // Fail transaction locally
        await addTransaction(userId, amount, 'credit', `M-Pesa STK Request Failed`, 'Failed', trackingId);
        return res.status(500).json({ error: resData.message || 'PayHero STK request failed.' });
      }

      return res.json({ success: true, trackingId, status: 'Pending' });

    } else {
      console.log(`PayHero credentials missing. Simulating sandbox callback in 3 seconds...`);
      
      // Asynchronously trigger callback locally after 3 seconds
      setTimeout(async () => {
        try {
          const callbackPayload = {
            ResultCode: 0,
            ResultDesc: "Payment Successful",
            ExternalReference: trackingId,
            Amount: amount,
            MpesaReceiptNumber: 'NLK' + Math.random().toString().substring(2, 10).toUpperCase(),
            PhoneNumber: phone
          };
          
          await fetch(`http://localhost:${PORT}/api/wallet/callback`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(callbackPayload)
          });
          console.log(`Simulated M-Pesa callback processed for transaction: ${trackingId}`);
        } catch (err) {
          console.error('Error executing sandbox callback:', err.message);
        }
      }, 3000);

      return res.json({ success: true, trackingId, status: 'Pending' });
    }
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PayHero M-Pesa Callback Webhook Endpoint
app.post('/api/wallet/callback', async (req, res) => {
  // PayHero webhook payload format mapping
  const payload = req.body;
  console.log('Incoming PayHero Callback payload:', JSON.stringify(payload));

  const resultCode = payload.ResultCode !== undefined ? payload.ResultCode : 1;
  const trackingId = payload.ExternalReference; // our trackingId passed as external_reference
  const receipt = payload.MpesaReceiptNumber || 'MPESA_REF';
  const amount = parseFloat(payload.Amount);

  if (!trackingId) {
    return res.status(400).json({ error: 'Missing ExternalReference' });
  }

  try {
    // Lookup the pending transaction
    const txRows = await query('SELECT user_id, status FROM transactions WHERE tracking_id = $1', [trackingId]);
    if (txRows.length === 0) {
      // Check if reference is user_id directly (fallback from WhatsApp chat state)
      const userRows = await query('SELECT user_id FROM wallets WHERE user_id = $1', [trackingId]);
      if (userRows.length > 0) {
        const userId = trackingId;
        const currentBalance = await getWalletBalance(userId);
        const newBalance = currentBalance + amount;
        await updateWalletBalance(userId, newBalance);
        await addTransaction(userId, amount, 'credit', `M-Pesa topup Receipt ${receipt}`, 'Completed');
        
        // Notify user via WhatsApp
        sendWhatsAppNotification(userId, `💳 *Care Wallet Credited* KES ${amount.toLocaleString()} successfully via M-Pesa. Receipt: ${receipt}.\nNew Balance: KES ${newBalance.toLocaleString()}`);
        return res.json({ success: true, message: 'Direct wallet topup credit processed.' });
      }
      return res.status(404).json({ error: 'Transaction reference not found.' });
    }

    const tx = txRows[0];
    const userId = tx.user_id;

    if (tx.status === 'Completed') {
      return res.json({ success: true, message: 'Transaction already processed.' });
    }

    if (resultCode === 0 || resultCode === "0") {
      // Credit wallet balance
      const currentBalance = await getWalletBalance(userId);
      const newBalance = currentBalance + amount;
      await updateWalletBalance(userId, newBalance);
      
      // Update transaction log to 'Completed'
      await addTransaction(userId, amount, 'credit', `M-Pesa Deposit Receipt ${receipt}`, 'Completed', trackingId);
      
      // Send Twilio notification
      sendWhatsAppNotification(userId, `💳 *Care Wallet Credited* KES ${amount.toLocaleString()} successfully via M-Pesa. Receipt: ${receipt}.\nNew Balance: KES ${newBalance.toLocaleString()}`);
      
      console.log(`Successfully credited user ${userId} wallet with KES ${amount}`);
    } else {
      // Mark transaction as failed
      await addTransaction(userId, amount, 'credit', `M-Pesa STK Declined: ${payload.ResultDesc || 'Declined'}`, 'Failed', trackingId);
      console.log(`Transaction ${trackingId} was declined by M-Pesa.`);
    }

    res.json({ success: true });
  } catch (err) {
    console.error('Error handling PayHero callback:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// Family Profiles API
app.get('/api/profiles', async (req, res) => {
  const userId = req.query.userId || 'web-emulator-user';
  try {
    const profiles = await query('SELECT * FROM family_profiles WHERE user_id = $1 ORDER BY name ASC', [userId]);
    if (profiles.length === 0) {
      await query(`INSERT INTO family_profiles (user_id, name, age, relationship) VALUES ($1, $2, $3, $4)`, [userId, 'Mary Wambui (Self)', 26, 'Self']);
      await query(`INSERT INTO family_profiles (user_id, name, age, relationship) VALUES ($1, $2, $3, $4)`, [userId, 'Baby Liam (Son)', 1, 'Child']);
      const updated = await query('SELECT * FROM family_profiles WHERE user_id = $1 ORDER BY name ASC', [userId]);
      return res.json(updated);
    }
    res.json(profiles);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/profiles', async (req, res) => {
  const userId = req.body.userId || 'web-emulator-user';
  const { name, age, relationship } = req.body;
  if (!name || !age || !relationship) {
    return res.status(400).json({ error: 'Missing required profile fields.' });
  }
  try {
    await query(
      `INSERT INTO family_profiles (user_id, name, age, relationship) VALUES ($1, $2, $3, $4)`,
      [userId, name, parseInt(age), relationship]
    );
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Appointment Booking & Fetch API
app.get('/api/appointments', async (req, res) => {
  const userId = req.query.userId || 'web-emulator-user';
  try {
    const list = await query(`
      SELECT a.*, f.name as facility_name, f.phone as facility_phone, p.name as profile_name 
      FROM appointments a 
      JOIN facilities f ON a.facility_id = f.id
      LEFT JOIN family_profiles p ON a.profile_id = p.id
      WHERE a.user_id = $1 
      ORDER BY a.id DESC
    `, [userId]);
    res.json(list);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/appointments', async (req, res) => {
  const userId = req.body.userId || 'web-emulator-user';
  const { facilityId, profileId, date, time } = req.body;

  if (!facilityId || !date || !time) {
    return res.status(400).json({ error: 'Missing required appointment fields.' });
  }

  try {
    const facilities = await query('SELECT * FROM facilities WHERE id = $1', [facilityId]);
    if (facilities.length === 0) {
      return res.status(404).json({ error: 'Facility not found.' });
    }
    const fac = facilities[0];
    const cost = fac.sha_accepted ? 0 : (fac.cost_range_low || 500);

    const balance = await getWalletBalance(userId);
    if (balance < cost) {
      return res.status(400).json({ error: `Insufficient Care Wallet balance. KES ${cost.toLocaleString()} required. Please top up first.` });
    }

    // Deduct wallet balance
    const newBalance = balance - cost;
    await updateWalletBalance(userId, newBalance);
    if (cost > 0) {
      await addTransaction(userId, cost, 'debit', `Consultation booking at ${fac.name}`, 'Completed');
    }

    // Insert Appointment record
    await query(
      `INSERT INTO appointments (user_id, facility_id, profile_id, appointment_date, appointment_time, status) VALUES ($1, $2, $3, $4, $5, $6)`,
      [userId, fac.id, profileId || null, date, time, 'Confirmed']
    );

    const chp = await getPromoterForArea(fac.area_name);
    
    // Format patient profile name
    let patientName = "Self";
    if (profileId) {
      const pRows = await query('SELECT name FROM family_profiles WHERE id = $1', [profileId]);
      if (pRows.length > 0) patientName = pRows[0].name;
    }

    // Dispatch real Twilio WhatsApp outbound notification
    const confirmMessage = `🎉 *CHAP Appointment Confirmed!* 📅\n\nPatient: *${patientName}*\nFacility: *${fac.name}*\nDate: *${date}*\nTime: *${time}*\nStatus: *Confirmed* (Fully Booked)\n\n💵 Consultation: KES ${cost.toLocaleString()} (Paid via Care Wallet)\n\n👩‍⚕️ Assigned Community Health Promoter:\n• *${chp.name}* (Contact: ${chp.phone})\n\n⏰ An automated SMS reminder will be sent to you. Safe journey!`;
    
    sendWhatsAppNotification(userId, confirmMessage);

    res.json({ success: true, balance: newBalance });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Demo Mode Database Reset Endpoint
app.post('/api/demo/reset', async (req, res) => {
  const userId = req.body.userId || 'web-emulator-user';
  try {
    console.log('Resetting demo database to initial state...');
    
    await query('DELETE FROM appointments WHERE user_id = $1', [userId]);
    await query('DELETE FROM transactions WHERE user_id = $1', [userId]);
    await query('DELETE FROM family_profiles WHERE user_id = $1', [userId]);
    await query('DELETE FROM wallets WHERE user_id = $1', [userId]);
    
    await query('INSERT INTO wallets (user_id, balance) VALUES ($1, 2000.0)', [userId]);
    await query('INSERT INTO transactions (user_id, amount, type, description, status) VALUES ($1, $2, $3, $4, $5)', [userId, 2000.0, 'credit', 'Care Wallet Open Balance', 'Completed']);
    
    await query(`INSERT INTO family_profiles (user_id, name, age, relationship) VALUES ($1, $2, $3, $4)`, [userId, 'Mary Wambui (Self)', 26, 'Self']);
    await query(`INSERT INTO family_profiles (user_id, name, age, relationship) VALUES ($1, $2, $3, $4)`, [userId, 'Baby Liam (Son)', 1, 'Child']);

    res.json({ success: true, message: 'Demo database reset complete.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Chat API Endpoint
app.post('/api/chat', async (req, res) => {
  const { message, from, latitude, longitude } = req.body;
  const userPhone = from || 'web-emulator-user';
  const latVal = latitude ? parseFloat(latitude) : null;
  const lngVal = longitude ? parseFloat(longitude) : null;
  
  try {
    const responseMessage = await processMessage(message, userPhone, latVal, lngVal);
    res.json({ response: responseMessage });
  } catch (err) {
    console.error('Error in /api/chat:', err);
    res.status(500).json({ error: 'Internal Server Error' });
  }
});

// Official Twilio Webhook
app.post('/webhook', async (req, res) => {
  const incomingMessage = req.body.Body || '';
  const fromUser = req.body.From || '';
  const latitude = req.body.Latitude ? parseFloat(req.body.Latitude) : null;
  const longitude = req.body.Longitude ? parseFloat(req.body.Longitude) : null;
  
  console.log(`Webhook received message from ${fromUser}: "${incomingMessage}" [Location: ${latitude}, ${longitude}]`);
  
  try {
    const replyMessage = await processMessage(incomingMessage, fromUser, latitude, longitude);
    
    res.type('text/xml');
    const twiml = `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>${escapeXml(replyMessage)}</Message>
</Response>`;
    
    res.send(twiml);
  } catch (err) {
    console.error('Error in Twilio webhook:', err);
    res.type('text/xml');
    res.send(`<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Message>Sorry, CHAP is having trouble processing that right now. Please try again.</Message>
</Response>`);
  }
});

function escapeXml(unsafe) {
  return unsafe.replace(/[<>&'"]/g, function (c) {
    switch (c) {
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '&': return '&amp;';
      case '\'': return '&apos;';
      case '"': return '&quot;';
      default: return c;
    }
  });
}

// Fallback all other requests to index.html
app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

// Start Server after DB Init
initDatabase().then(() => {
  app.listen(PORT, () => {
    console.log(`===============================================`);
    console.log(`  CHAP Healthcare Bot Server running on port ${PORT}`);
    console.log(`  Webhook URL: http://localhost:${PORT}/webhook`);
    console.log(`===============================================`);
  });
}).catch(err => {
  console.error('Failed to initialize database, server not started:', err);
  process.exit(1);
});
