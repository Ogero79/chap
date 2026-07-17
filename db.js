const path = require('path');
const fs = require('fs');

const isPostgres = !!process.env.DATABASE_URL;

let pgPool = null;
let sqliteDb = null;

if (isPostgres) {
  const { Pool } = require('pg');
  pgPool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
      rejectUnauthorized: false
    }
  });
  console.log('Database connected: PostgreSQL');
} else {
  const { DatabaseSync } = require('node:sqlite');
  const dbPath = path.join(__dirname, 'chap.db');
  sqliteDb = new DatabaseSync(dbPath);
  console.log('Database connected: SQLite (' + dbPath + ')');
}

/**
 * Executes a query with arguments.
 * Supports standard PostgreSQL $1, $2 placeholder style.
 * For SQLite, $1, $2 placeholders are mapped to ?.
 */
async function query(sql, params = []) {
  if (isPostgres) {
    try {
      const res = await pgPool.query(sql, params);
      return res.rows;
    } catch (err) {
      console.error('Postgres query error:', err, 'SQL:', sql, 'Params:', params);
      throw err;
    }
  } else {
    try {
      const sqliteSql = sql.replace(/\$\d+/g, '?');
      const stmt = sqliteDb.prepare(sqliteSql);
      
      const upperSql = sql.trim().toUpperCase();
      if (upperSql.startsWith('SELECT')) {
        const rows = stmt.all(...params);
        return rows.map(row => {
          if ('sha_accepted' in row) {
            row.sha_accepted = row.sha_accepted === 1 || row.sha_accepted === true;
          }
          if ('pharmacy_available' in row) {
            row.pharmacy_available = row.pharmacy_available === 1 || row.pharmacy_available === true;
          }
          if ('laboratory_available' in row) {
            row.laboratory_available = row.laboratory_available === 1 || row.laboratory_available === true;
          }
          if ('maternity_services' in row) {
            row.maternity_services = row.maternity_services === 1 || row.maternity_services === true;
          }
          return row;
        });
      } else {
        const res = stmt.run(...params);
        return { rowCount: res.changes };
      }
    } catch (err) {
      console.error('SQLite query error:', err, 'SQL:', sql, 'Params:', params);
      throw err;
    }
  }
}

const seedFacilities = [
  {
    name: "Nakuru County Teaching and Referral Hospital (PGH)",
    latitude: -0.2825,
    longitude: 36.0745,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 2000,
    phone: "+254722000001",
    area_name: "Nakuru Town",
    average_wait_time: 45,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.2,
    accessibility_score: 92
  },
  {
    name: "Naivasha Sub-County Referral Hospital",
    latitude: -0.7169,
    longitude: 36.4285,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 1500,
    phone: "+254722000002",
    area_name: "Naivasha",
    average_wait_time: 35,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.0,
    accessibility_score: 88
  },
  {
    name: "Molo Sub-County Hospital",
    latitude: -0.2486,
    longitude: 35.7364,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 1500,
    phone: "+254722000003",
    area_name: "Molo",
    average_wait_time: 30,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 3.8,
    accessibility_score: 85
  },
  {
    name: "Gilgil Sub-County Hospital",
    latitude: -0.4851,
    longitude: 36.3218,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 1500,
    phone: "+254722000004",
    area_name: "Gilgil",
    average_wait_time: 25,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 3.9,
    accessibility_score: 84
  },
  {
    name: "Njoro Sub-County Hospital",
    latitude: -0.3298,
    longitude: 35.9405,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 1200,
    phone: "+254722000005",
    area_name: "Njoro",
    average_wait_time: 20,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.1,
    accessibility_score: 90
  },
  {
    name: "Bahati Sub-County Hospital",
    latitude: -0.1558,
    longitude: 36.1601,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 1200,
    phone: "+254722000006",
    area_name: "Bahati",
    average_wait_time: 25,
    pharmacy_available: true,
    laboratory_available: false,
    maternity_services: true,
    patient_rating: 3.7,
    accessibility_score: 80
  },
  {
    name: "Mediheal Hospital Nakuru",
    latitude: -0.2858,
    longitude: 36.0886,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 5000,
    cost_range_high: 30000,
    phone: "+254722000007",
    area_name: "Nakuru Town",
    average_wait_time: 15,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.7,
    accessibility_score: 95
  },
  {
    name: "Valley Hospital Nakuru",
    latitude: -0.2921,
    longitude: 36.0792,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 4000,
    cost_range_high: 25000,
    phone: "+254722000008",
    area_name: "Nakuru Town",
    average_wait_time: 20,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.4,
    accessibility_score: 91
  },
  {
    name: "Evans Sunrise Medical Centre",
    latitude: -0.2831,
    longitude: 36.0772,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: false,
    cost_range_low: 6000,
    cost_range_high: 35000,
    phone: "+254722000009",
    area_name: "Nakuru Town",
    average_wait_time: 10,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.5,
    accessibility_score: 93
  },
  {
    name: "Bondeni Maternity Hospital",
    latitude: -0.2917,
    longitude: 36.0825,
    services: "maternal_health",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 1000,
    phone: "+254722000010",
    area_name: "Nakuru Town",
    average_wait_time: 15,
    pharmacy_available: true,
    laboratory_available: false,
    maternity_services: true,
    patient_rating: 4.3,
    accessibility_score: 87
  },
  {
    name: "Nakuru Maternity & Nursing Home",
    latitude: -0.2890,
    longitude: 36.0700,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 3000,
    cost_range_high: 15000,
    phone: "+254722000011",
    area_name: "Nakuru Town",
    average_wait_time: 25,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.0,
    accessibility_score: 86
  },
  {
    name: "St. Joseph's Nursing and Maternity Home",
    latitude: -0.2950,
    longitude: 36.0680,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 2500,
    cost_range_high: 12000,
    phone: "+254722000012",
    area_name: "Nakuru Town",
    average_wait_time: 30,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.1,
    accessibility_score: 88
  },
  {
    name: "Egerton University Sanatorium",
    latitude: -0.3698,
    longitude: 35.9272,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 100,
    cost_range_high: 2500,
    phone: "+254722000013",
    area_name: "Njoro",
    average_wait_time: 15,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.0,
    accessibility_score: 89
  },
  {
    name: "Kampi Ya Moto Dispensary",
    latitude: -0.1332,
    longitude: 35.9329,
    services: "pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 500,
    phone: "+254722000014",
    area_name: "Kampi Ya Moto",
    average_wait_time: 10,
    pharmacy_available: true,
    laboratory_available: false,
    maternity_services: false,
    patient_rating: 3.6,
    accessibility_score: 75
  },
  {
    name: "Salgaa Dispensary",
    latitude: -0.1834,
    longitude: 35.8562,
    services: "pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 500,
    phone: "+254722000015",
    area_name: "Salgaa",
    average_wait_time: 15,
    pharmacy_available: true,
    laboratory_available: false,
    maternity_services: false,
    patient_rating: 3.8,
    accessibility_score: 78
  },
  {
    name: "Kabarak University Health Centre",
    latitude: -0.1706,
    longitude: 35.9687,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 500,
    cost_range_high: 5000,
    phone: "+254722000016",
    area_name: "Kabarak",
    average_wait_time: 15,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.3,
    accessibility_score: 90
  },
  {
    name: "St. Mary's Mission Hospital, Elementaita",
    latitude: -0.4431,
    longitude: 36.2435,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 500,
    cost_range_high: 4000,
    phone: "+254722000017",
    area_name: "Elementaita",
    average_wait_time: 25,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 4.2,
    accessibility_score: 87
  },
  {
    name: "Subukia Sub-County Hospital",
    latitude: 0.0135,
    longitude: 36.2163,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 1500,
    phone: "+254722000018",
    area_name: "Subukia",
    average_wait_time: 20,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 3.9,
    accessibility_score: 83
  },
  {
    name: "Olenguruone Sub-County Hospital",
    latitude: -0.5843,
    longitude: 35.6811,
    services: "maternal_health,pediatric_outpatient,general_outpatient",
    sha_accepted: true,
    cost_range_low: 0,
    cost_range_high: 1500,
    phone: "+254722000019",
    area_name: "Olenguruone",
    average_wait_time: 20,
    pharmacy_available: true,
    laboratory_available: true,
    maternity_services: true,
    patient_rating: 3.8,
    accessibility_score: 82
  }
];

const seedPromoters = [
  { area_name: "Nakuru Town", name: "Mary Wanjiku", phone: "+254711111111" },
  { area_name: "Naivasha", name: "Jane Koech", phone: "+254722222222" },
  { area_name: "Molo", name: "John Kamau", phone: "+254733333333" },
  { area_name: "Njoro", name: "David Kiprop", phone: "+254744444444" },
  { area_name: "Gilgil", name: "Alice Chebet", phone: "+254755555555" },
  { area_name: "Bahati", name: "Grace Mwangi", phone: "+254766666666" },
  { area_name: "Kampi Ya Moto", name: "Samuel Omwamba", phone: "+254777777777" },
  { area_name: "Salgaa", name: "Peter Njoroge", phone: "+254799999999" },
  { area_name: "Kabarak", name: "Samuel Omwamba", phone: "+254777777777" },
  { area_name: "Elementaita", name: "Sarah Nduta", phone: "+254788888888" },
  { area_name: "Subukia", name: "Peter Njoroge", phone: "+254799999999" },
  { area_name: "Olenguruone", name: "Mercy Cherotich", phone: "+254700000000" }
];

/**
 * Initializes the database schema and seeds with realistic facilities in Nakuru County.
 */
async function initDatabase() {
  console.log('Initializing database tables...');
  
  if (isPostgres) {
    // 1. Upgrade schema or create table
    await query(`
      CREATE TABLE IF NOT EXISTS facilities (
        id SERIAL PRIMARY KEY,
        name TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        services TEXT NOT NULL,
        sha_accepted BOOLEAN NOT NULL,
        cost_range_low INTEGER,
        cost_range_high INTEGER,
        phone TEXT,
        area_name TEXT,
        average_wait_time INTEGER DEFAULT 20,
        pharmacy_available BOOLEAN DEFAULT TRUE,
        laboratory_available BOOLEAN DEFAULT TRUE,
        maternity_services BOOLEAN DEFAULT TRUE,
        patient_rating REAL DEFAULT 4.0,
        accessibility_score INTEGER DEFAULT 80
      );
    `);

    // Dynamic Alter table to add fields if upgrading Postgres on-the-fly
    try {
      await query(`ALTER TABLE facilities ADD COLUMN IF NOT EXISTS average_wait_time INTEGER DEFAULT 20`);
      await query(`ALTER TABLE facilities ADD COLUMN IF NOT EXISTS pharmacy_available BOOLEAN DEFAULT TRUE`);
      await query(`ALTER TABLE facilities ADD COLUMN IF NOT EXISTS laboratory_available BOOLEAN DEFAULT TRUE`);
      await query(`ALTER TABLE facilities ADD COLUMN IF NOT EXISTS maternity_services BOOLEAN DEFAULT TRUE`);
      await query(`ALTER TABLE facilities ADD COLUMN IF NOT EXISTS patient_rating REAL DEFAULT 4.0`);
      await query(`ALTER TABLE facilities ADD COLUMN IF NOT EXISTS accessibility_score INTEGER DEFAULT 80`);
      await query(`ALTER TABLE transactions ADD COLUMN IF NOT EXISTS tracking_id TEXT`);
    } catch (e) {
      console.log('Postgres columns already existed or could not be altered.');
    }

    // 2. Create other relational tables
    await query(`
      CREATE TABLE IF NOT EXISTS promoters (
        id SERIAL PRIMARY KEY,
        area_name TEXT NOT NULL UNIQUE,
        name TEXT NOT NULL,
        phone TEXT NOT NULL
      );
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS family_profiles (
        id SERIAL PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        age INTEGER NOT NULL,
        relationship TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS wallets (
        user_id TEXT PRIMARY KEY,
        balance REAL NOT NULL DEFAULT 0.0,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS transactions (
        id SERIAL PRIMARY KEY,
        user_id TEXT NOT NULL,
        amount REAL NOT NULL,
        type TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL,
        tracking_id TEXT,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    await query(`
      CREATE TABLE IF NOT EXISTS appointments (
        id SERIAL PRIMARY KEY,
        user_id TEXT NOT NULL,
        facility_id INTEGER NOT NULL,
        profile_id INTEGER,
        appointment_date TEXT NOT NULL,
        appointment_time TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Confirmed',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      );
    `);

    // Seeding Check
    const rows = await query('SELECT count(*) FROM facilities');
    const count = parseInt(rows[0].count, 10);
    if (count < seedFacilities.length) {
      console.log('Re-seeding PostgreSQL facilities...');
      await query('DELETE FROM facilities');
      for (const fac of seedFacilities) {
        await query(`
          INSERT INTO facilities (name, latitude, longitude, services, sha_accepted, cost_range_low, cost_range_high, phone, area_name, average_wait_time, pharmacy_available, laboratory_available, maternity_services, patient_rating, accessibility_score)
          VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
        `, [
          fac.name, fac.latitude, fac.longitude, fac.services,
          fac.sha_accepted, fac.cost_range_low, fac.cost_range_high, fac.phone, fac.area_name,
          fac.average_wait_time, fac.pharmacy_available, fac.laboratory_available, fac.maternity_services, fac.patient_rating, fac.accessibility_score
        ]);
      }
    }

    const promCount = await query('SELECT count(*) FROM promoters');
    if (parseInt(promCount[0].count, 10) === 0) {
      for (const p of seedPromoters) {
        await query(`INSERT INTO promoters (area_name, name, phone) VALUES ($1, $2, $3) ON CONFLICT (area_name) DO NOTHING`, [p.area_name, p.name, p.phone]);
      }
    }

  } else {
    // SQLite - dynamic upgrade check
    let rebuildSQLite = false;
    try {
      // Test if column accessibility_score exists
      sqliteDb.prepare('SELECT accessibility_score FROM facilities LIMIT 1').get();
    } catch (e) {
      console.log('SQLite facilities table is outdated. Rebuilding...');
      rebuildSQLite = true;
    }

    if (rebuildSQLite) {
      sqliteDb.exec(`DROP TABLE IF EXISTS facilities;`);
    }

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS facilities (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        latitude REAL NOT NULL,
        longitude REAL NOT NULL,
        services TEXT NOT NULL,
        sha_accepted INTEGER NOT NULL,
        cost_range_low INTEGER,
        cost_range_high INTEGER,
        phone TEXT,
        area_name TEXT,
        average_wait_time INTEGER DEFAULT 20,
        pharmacy_available INTEGER DEFAULT 1,
        laboratory_available INTEGER DEFAULT 1,
        maternity_services INTEGER DEFAULT 1,
        patient_rating REAL DEFAULT 4.0,
        accessibility_score INTEGER DEFAULT 80
      );
    `);

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS promoters (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        area_name TEXT UNIQUE NOT NULL,
        name TEXT NOT NULL,
        phone TEXT NOT NULL
      );
    `);

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS family_profiles (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        name TEXT NOT NULL,
        age INTEGER NOT NULL,
        relationship TEXT NOT NULL,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS wallets (
        user_id TEXT PRIMARY KEY,
        balance REAL NOT NULL DEFAULT 0.0,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS transactions (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        amount REAL NOT NULL,
        type TEXT NOT NULL,
        description TEXT,
        status TEXT NOT NULL,
        tracking_id TEXT,
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);

    try {
      sqliteDb.prepare('SELECT tracking_id FROM transactions LIMIT 1').get();
    } catch (e) {
      console.log('SQLite transactions table missing tracking_id. Migrating...');
      sqliteDb.exec('ALTER TABLE transactions ADD COLUMN tracking_id TEXT;');
    }

    sqliteDb.exec(`
      CREATE TABLE IF NOT EXISTS appointments (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        user_id TEXT NOT NULL,
        facility_id INTEGER NOT NULL,
        profile_id INTEGER,
        appointment_date TEXT NOT NULL,
        appointment_time TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'Confirmed',
        created_at TEXT DEFAULT CURRENT_TIMESTAMP
      );
    `);

    const countRes = sqliteDb.prepare('SELECT count(*) as count FROM facilities').get();
    const count = countRes ? countRes.count : 0;
    
    if (count === 0) {
      console.log('Seeding SQLite database with facilities (extended)...');
      const insertStmt = sqliteDb.prepare(`
        INSERT INTO facilities (name, latitude, longitude, services, sha_accepted, cost_range_low, cost_range_high, phone, area_name, average_wait_time, pharmacy_available, laboratory_available, maternity_services, patient_rating, accessibility_score)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      
      for (const fac of seedFacilities) {
        insertStmt.run(
          fac.name, fac.latitude, fac.longitude, fac.services,
          fac.sha_accepted ? 1 : 0, fac.cost_range_low, fac.cost_range_high, fac.phone, fac.area_name,
          fac.average_wait_time, fac.pharmacy_available ? 1 : 0, fac.laboratory_available ? 1 : 0, fac.maternity_services ? 1 : 0, fac.patient_rating, fac.accessibility_score
        );
      }
      console.log(`Seeded ${seedFacilities.length} facilities successfully into SQLite.`);
    }

    const promRes = sqliteDb.prepare('SELECT count(*) as count FROM promoters').get();
    const promCount = promRes ? promRes.count : 0;
    if (promCount === 0) {
      console.log('Seeding promoters...');
      const insertProm = sqliteDb.prepare(`INSERT OR IGNORE INTO promoters (area_name, name, phone) VALUES (?, ?, ?)`);
      for (const p of seedPromoters) {
        insertProm.run(p.area_name, p.name, p.phone);
      }
    }
  }

  // Pre-seed a default wallet with 2000 KES for 'web-emulator-user' so Demo Mode is pre-loaded!
  try {
    const defaultUser = 'web-emulator-user';
    const walletRows = await query('SELECT * FROM wallets WHERE user_id = $1', [defaultUser]);
    if (walletRows.length === 0) {
      if (isPostgres) {
        await query('INSERT INTO wallets (user_id, balance) VALUES ($1, $2)', [defaultUser, 2000.0]);
        await query('INSERT INTO transactions (user_id, amount, type, description, status) VALUES ($1, $2, $3, $4, $5)', [defaultUser, 2000.0, 'credit', 'Demo Mode Pre-seed', 'Completed']);
      } else {
        sqliteDb.prepare('INSERT INTO wallets (user_id, balance) VALUES (?, ?)').run(defaultUser, 2000.0);
        sqliteDb.prepare('INSERT INTO transactions (user_id, amount, type, description, status) VALUES (?, ?, ?, ?, ?)').run(defaultUser, 2000.0, 'credit', 'Demo Mode Pre-seed', 'Completed');
      }
      console.log('Pre-seeded default user wallet with KES 2,000.00');
    }
  } catch (err) {
    console.warn('Could not pre-seed wallet:', err.message);
  }
}

module.exports = {
  query,
  initDatabase,
  seedFacilities
};
