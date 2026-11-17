const { randomUUID } = require("node:crypto");

function initialiseOrganisations(db) {
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS organisations (
      id TEXT PRIMARY KEY NOT NULL,
      name TEXT NOT NULL CHECK (length(name) BETWEEN 2 AND 120)
    );
    CREATE TABLE IF NOT EXISTS business_entities (
      id TEXT PRIMARY KEY NOT NULL,
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      name TEXT NOT NULL,
      gstin TEXT,
      industry TEXT NOT NULL,
      financial_year_start TEXT NOT NULL,
      timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata' CHECK (timezone = 'Asia/Kolkata'),
      currency TEXT NOT NULL DEFAULT 'INR' CHECK (currency = 'INR')
    );
    CREATE TABLE IF NOT EXISTS organisation_memberships (
      user_id TEXT NOT NULL,
      organisation_id TEXT NOT NULL REFERENCES organisations(id),
      role TEXT NOT NULL CHECK (role = 'Owner'),
      PRIMARY KEY (user_id, organisation_id)
    );
  `);
}

function createFirstWorkspace(db, userId, input) {
  if (typeof userId !== "string" || !userId.trim()) throw new Error("A verified user identifier is required.");
  db.exec("BEGIN IMMEDIATE");
  try {
    const existing = db.prepare(`
      SELECT o.id AS organisationId, e.id AS entityId, e.name AS entityName
      FROM organisation_memberships m
      JOIN organisations o ON o.id = m.organisation_id
      LEFT JOIN business_entities e ON e.organisation_id = o.id
      WHERE m.user_id = ? ORDER BY o.id, e.id LIMIT 1
    `).get(userId);
    if (existing) {
      db.exec("COMMIT");
      return { ...existing, created: false };
    }

    const read = key => typeof input?.[key] === "string" ? input[key].trim() : "";
    const organisation = read("organisation");
    const entityName = read("entity");
    const gstin = read("gstin").toUpperCase();
    const industry = read("industry");
    const year = read("year");
    const fields = {};
    if (organisation.length < 2 || organisation.length > 120) fields.organisation = "Enter 2–120 characters.";
    if (!entityName || entityName.length > 120) fields.entity = "Enter a business entity name of up to 120 characters.";
    if (gstin && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstin)) fields.gstin = "Enter a valid 15-character GSTIN format.";
    if (!["Trading / Distribution", "Manufacturing", "Services", "Other"].includes(industry)) fields.industry = "Choose an industry.";
    if (!["1 April", "1 January", "1 July", "1 October"].includes(year)) fields.year = "Choose a financial year start.";
    if (Object.keys(fields).length) {
      throw Object.assign(new Error("Check the setup fields."), { fields });
    }
    const organisationId = randomUUID();
    const entityId = randomUUID();
    db.prepare("INSERT INTO organisations (id, name) VALUES (?, ?)").run(organisationId, organisation);
    db.prepare(`INSERT INTO business_entities (id, organisation_id, name, gstin, industry, financial_year_start)
      VALUES (?, ?, ?, ?, ?, ?)`).run(entityId, organisationId, entityName, gstin || null, industry, year);
    db.prepare("INSERT INTO organisation_memberships VALUES (?, ?, 'Owner')").run(userId, organisationId);
    db.exec("COMMIT");
    return { organisationId, entityId, entityName, created: true };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

module.exports = { initialiseOrganisations, createFirstWorkspace };
