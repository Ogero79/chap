/**
 * Module for parsing user intent, including emergency detection,
 * keyword matching (English & Swahili), and Gemini fallback classification.
 */

// List of emergency terms that trigger immediate redirection to Kenya's national emergency services
const EMERGENCY_KEYWORDS = [
  "not breathing", "unconscious", "severe bleeding", "can't wake up", "cannot wake up",
  "no pulse", "choking", "seizure", "heart attack", "convulsion", "bleeding heavily",
  "unresponsive", "poison", "emergency", "breathing difficulties", "difficulties breathing",
  "cannot breathe", "gasping for air",
  // Swahili emergency terms
  "haumii", "kupoteza fahamu", "damu nyingi", "hawezi kuamka", "dharura", "kupumua kwa shida"
];

const MATERNAL_KEYWORDS = [
  "antenatal", "pregnant", "pregnancy", "prenatal", "maternal", "midwife", "giving birth",
  "delivery", "labor", "labour", "mother clinic", "gynae", "gynecology",
  // Swahili maternal terms
  "mimba", "mjamzito", "kujifungua", "uzazi", "kliniki ya akina mama", "uzazi wa mpango"
];

const PEDIATRIC_KEYWORDS = [
  "fever", "child sick", "child illness", "my child", "my baby", "baby", "pediatric",
  "child", "infant", "toddler", "diarrhea child", "cough baby", "vomiting baby", "sick kid",
  "kid sick", "immunization", "vaccine child", "children clinic", "paediatric",
  // Swahili pediatric terms
  "mtoto", "mtoto mchanga", "homa ya mtoto", "mtoto mgonjwa", "kliniki ya watoto"
];

/**
 * Checks if a message contains signs of a medical emergency.
 * @param {string} text 
 * @returns {boolean}
 */
function isEmergency(text) {
  const normalized = text.toLowerCase();
  return EMERGENCY_KEYWORDS.some(keyword => normalized.includes(keyword));
}

/**
 * Classifies a user query using keywords.
 * @param {string} text 
 * @returns {string|null} service_type or null if no match
 */
function classifyByKeywords(text) {
  const normalized = text.toLowerCase();
  
  // Check maternal keywords first
  if (MATERNAL_KEYWORDS.some(kw => normalized.includes(kw))) {
    return 'maternal_health';
  }
  
  // Check pediatric keywords next
  if (PEDIATRIC_KEYWORDS.some(kw => normalized.includes(kw))) {
    return 'pediatric_outpatient';
  }
  
  return null;
}

/**
 * Fallback classifier using the Gemini API via direct HTTP POST.
 * @param {string} text 
 * @returns {Promise<string|null>} service_type or null if API call fails
 */
async function classifyWithGemini(text) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.warn('Gemini API key is not configured. Skipping LLM fallback.');
    return null;
  }

  // Support newer gemini-2.5-flash, fallback to gemini-1.5-flash
  const models = ['gemini-2.5-flash', 'gemini-1.5-flash'];
  
  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const systemPrompt = `Classify this healthcare query into one of these service types: [maternal_health, pediatric_outpatient, general_outpatient]. Respond with only the service type (exact match). Do not diagnose or give medical advice. If it is general illness or does not fit the first two, respond with general_outpatient.`;
      
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify({
          contents: [{
            parts: [{
              text: `User query: "${text}"`
            }]
          }],
          systemInstruction: {
            parts: [{
              text: systemPrompt
            }]
          },
          generationConfig: {
            temperature: 0.0,
            maxOutputTokens: 20
          }
        }),
        signal: AbortSignal.timeout(5000) // 5 second timeout for conference WiFi stability
      });

      if (!response.ok) {
        throw new Error(`Gemini API HTTP error ${response.status} using ${model}`);
      }

      const data = await response.json();
      const resultText = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || '';
      
      // Clean up the text response (sometimes LLM appends newlines or quotes)
      const cleaned = resultText.replace(/['"`]/g, '').toLowerCase().trim();
      
      if (['maternal_health', 'pediatric_outpatient', 'general_outpatient'].includes(cleaned)) {
        console.log(`Gemini classifier successfully matched: ${cleaned} (using ${model})`);
        return cleaned;
      }
    } catch (err) {
      console.error(`Gemini API call failed for ${model}:`, err.message);
      // Continue to next model if this one failed
    }
  }
  
  return null;
}

/**
 * Core parsing orchestrator.
 * 
 * @param {string} text 
 * @returns {Promise<{ isEmergency: boolean, serviceType: string|null, fallbackNeeded: boolean }>}
 */
async function parseIntent(text) {
  // 1. Check emergency guardrails
  if (isEmergency(text)) {
    return { isEmergency: true, serviceType: null, fallbackNeeded: false };
  }
  
  // 2. Keyword-based matching
  let serviceType = classifyByKeywords(text);
  if (serviceType) {
    return { isEmergency: false, serviceType, fallbackNeeded: false };
  }
  
  // 3. LLM-based matching fallback
  serviceType = await classifyWithGemini(text);
  if (serviceType) {
    return { isEmergency: false, serviceType, fallbackNeeded: false };
  }
  
  // 4. Ultimate fallback (shows interactive menu to user)
  return { isEmergency: false, serviceType: null, fallbackNeeded: true };
}

module.exports = {
  parseIntent,
  isEmergency,
  classifyByKeywords,
  classifyWithGemini
};
