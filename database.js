const sqlite3 = require('sqlite3').verbose();
const path = require('path');
require('dotenv').config();

const dbPath = path.resolve(__dirname, process.env.DATABASE_PATH || 'database.sqlite');
const db = new sqlite3.Database(dbPath);

// Promisify database methods for ease of use
function run(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.run(sql, params, function (err) {
      if (err) reject(err);
      else resolve(this);
    });
  });
}

function get(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.get(sql, params, (err, row) => {
      if (err) reject(err);
      else resolve(row);
    });
  });
}

function all(sql, params = []) {
  return new Promise((resolve, reject) => {
    db.all(sql, params, (err, rows) => {
      if (err) reject(err);
      else resolve(rows);
    });
  });
}

// Initialize tables
async function initDatabase() {
  await run(`
    CREATE TABLE IF NOT EXISTS users (
      telegram_id INTEGER PRIMARY KEY,
      username TEXT,
      first_name TEXT,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS movies (
      code TEXT PRIMARY KEY,
      title TEXT,
      quality TEXT,
      file_id TEXT,
      file_type TEXT DEFAULT 'video',
      views INTEGER DEFAULT 0,
      created_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS channels (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      telegram_id TEXT UNIQUE,
      username TEXT,
      invite_link TEXT,
      title TEXT
    )
  `);

  await run(`
    CREATE TABLE IF NOT EXISTS downloads (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      telegram_id INTEGER,
      movie_code TEXT,
      downloaded_at DATETIME DEFAULT CURRENT_TIMESTAMP
    )
  `);
  console.log('Database initialized successfully.');
}

// User methods
async function saveUser(telegramId, username, firstName) {
  return run(
    `INSERT OR REPLACE INTO users (telegram_id, username, first_name) VALUES (?, ?, ?)`,
    [telegramId, username, firstName]
  );
}

async function getAllUsers() {
  return all(`SELECT telegram_id FROM users`);
}

async function getUsersCount() {
  const row = await get(`SELECT COUNT(*) as count FROM users`);
  return row ? row.count : 0;
}

// Movie methods
async function addMovie(code, title, quality, fileId, fileType = 'video') {
  return run(
    `INSERT OR REPLACE INTO movies (code, title, quality, file_id, file_type, views) VALUES (?, ?, ?, ?, ?, COALESCE((SELECT views FROM movies WHERE code = ?), 0))`,
    [code, title, quality, fileId, fileType, code]
  );
}

async function getMovie(code) {
  return get(`SELECT * FROM movies WHERE code = ?`, [code]);
}

async function incrementMovieViews(code) {
  return run(`UPDATE movies SET views = views + 1 WHERE code = ?`, [code]);
}

async function deleteMovie(code) {
  return run(`DELETE FROM movies WHERE code = ?`, [code]);
}

async function getMoviesCount() {
  const row = await get(`SELECT COUNT(*) as count FROM movies`);
  return row ? row.count : 0;
}

// Channel methods
async function addChannel(telegramId, username, inviteLink, title) {
  return run(
    `INSERT OR REPLACE INTO channels (telegram_id, username, invite_link, title) VALUES (?, ?, ?, ?)`,
    [telegramId, username, inviteLink, title]
  );
}

async function deleteChannel(telegramId) {
  return run(`DELETE FROM channels WHERE telegram_id = ?`, [telegramId]);
}

async function getChannels() {
  return all(`SELECT * FROM channels`);
}

// Download stats methods
async function logDownload(telegramId, movieCode) {
  await run(`INSERT INTO downloads (telegram_id, movie_code) VALUES (?, ?)`, [telegramId, movieCode]);
  await incrementMovieViews(movieCode);
}

async function getDownloadsCount() {
  const row = await get(`SELECT COUNT(*) as count FROM downloads`);
  return row ? row.count : 0;
}

async function getStats() {
  const users = await getUsersCount();
  const movies = await getMoviesCount();
  const downloads = await getDownloadsCount();
  return { users, movies, downloads };
}

module.exports = {
  initDatabase,
  saveUser,
  getAllUsers,
  getUsersCount,
  addMovie,
  getMovie,
  deleteMovie,
  getMoviesCount,
  addChannel,
  deleteChannel,
  getChannels,
  logDownload,
  getStats
};
