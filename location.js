/**
 * Utility to resolve location from either a WhatsApp location pin
 * or free-text county area names.
 */

// Coordinates for the center of various sub-counties/areas in Nakuru County
const AREA_COORDINATES = {
  "nakuru town": { latitude: -0.283, longitude: 36.07, canonical: "Nakuru Town" },
  "nakuru": { latitude: -0.283, longitude: 36.07, canonical: "Nakuru Town" },
  "town": { latitude: -0.283, longitude: 36.07, canonical: "Nakuru Town" },
  "bondeni": { latitude: -0.2917, longitude: 36.0825, canonical: "Nakuru Town" },
  "naivasha": { latitude: -0.7169, longitude: 36.4285, canonical: "Naivasha" },
  "molo": { latitude: -0.2486, longitude: 35.7364, canonical: "Molo" },
  "gilgil": { latitude: -0.4851, longitude: 36.3218, canonical: "Gilgil" },
  "njoro": { latitude: -0.3298, longitude: 35.9405, canonical: "Njoro" },
  "bahati": { latitude: -0.1558, longitude: 36.1601, canonical: "Bahati" },
  "kampi ya moto": { latitude: -0.1332, longitude: 35.9329, canonical: "Kampi Ya Moto" },
  "salgaa": { latitude: -0.1834, longitude: 35.8562, canonical: "Salgaa" },
  "kabarak": { latitude: -0.1706, longitude: 35.9687, canonical: "Kabarak" },
  "elementaita": { latitude: -0.4431, longitude: 36.2435, canonical: "Elementaita" },
  "subukia": { latitude: 0.0135, longitude: 36.2163, canonical: "Subukia" },
  "olenguruone": { latitude: -0.5843, longitude: 35.6811, canonical: "Olenguruone" },
  "kuresoi": { latitude: -0.5843, longitude: 35.6811, canonical: "Olenguruone" },
  "rongai": { latitude: -0.17, longitude: 35.97, canonical: "Kabarak" }
};

/**
 * Resolves coordinates from raw text by matching against known Nakuru County areas.
 * @param {string} text 
 * @returns {{ latitude: number, longitude: number, name: string }|null}
 */
function resolveAreaFromText(text) {
  if (!text) return null;
  const normalized = text.toLowerCase().trim();
  
  // Check direct matches first
  for (const area of Object.keys(AREA_COORDINATES)) {
    if (normalized.includes(area)) {
      const coord = AREA_COORDINATES[area];
      return {
        latitude: coord.latitude,
        longitude: coord.longitude,
        name: coord.canonical
      };
    }
  }
  
  return null;
}

/**
 * Parses Twilio WhatsApp request body for location pin values.
 * Twilio sends location coordinates in parameters: Latitude and Longitude.
 * 
 * @param {object} body Twilio webhook request body
 * @returns {{ latitude: number, longitude: number }|null}
 */
function resolveLocationFromTwilio(body) {
  if (body && body.Latitude && body.Longitude) {
    const lat = parseFloat(body.Latitude);
    const lng = parseFloat(body.Longitude);
    if (!isNaN(lat) && !isNaN(lng)) {
      return {
        latitude: lat,
        longitude: lng,
        name: "Shared Location"
      };
    }
  }
  return null;
}

module.exports = {
  resolveAreaFromText,
  resolveLocationFromTwilio,
  AREA_COORDINATES
};
