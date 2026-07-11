const fs = require('fs').promises;
const path = require('path');
require('dotenv').config();

// JSON baza fayli manzili
const dbPath = path.resolve(__dirname, process.env.DATABASE_PATH || 'database.json');

let dbData = {
  users: {},
  movies: {},
  channels: {},
  downloads: []
};

// Bazani faylga yozish
async function saveToFile() {
  try {
    await fs.writeFile(dbPath, JSON.stringify(dbData, null, 2), 'utf8');
  } catch (err) {
    console.error('JSON database yozishda xatolik:', err);
  }
}

// Bazani fayldan o'qish
async function loadFromFile() {
  try {
    const data = await fs.readFile(dbPath, 'utf8');
    dbData = JSON.parse(data);
  } catch (err) {
    // Fayl mavjud bo'lmasa, yangi struktura bilan fayl yaratiladi
    await saveToFile();
  }
}

// Baza jadvallarini yuklash
async function initDatabase() {
  await loadFromFile();
  console.log('JSON Database initialized successfully.');
}

// User funksiyalari
async function saveUser(telegramId, username, firstName) {
  dbData.users[telegramId] = {
    telegram_id: Number(telegramId),
    username,
    first_name: firstName,
    created_at: new Date().toISOString()
  };
  await saveToFile();
}

async function getAllUsers() {
  return Object.values(dbData.users);
}

async function getUsersCount() {
  return Object.keys(dbData.users).length;
}

// Movie funksiyalari
async function addMovie(code, title, quality, fileId, fileType = 'video') {
  const existing = dbData.movies[code] || {};
  dbData.movies[code] = {
    code,
    title,
    quality,
    file_id: fileId,
    file_type: fileType,
    views: existing.views || 0,
    created_at: existing.created_at || new Date().toISOString()
  };
  await saveToFile();
}

async function getMovie(code) {
  return dbData.movies[code] || null;
}

async function incrementMovieViews(code) {
  if (dbData.movies[code]) {
    dbData.movies[code].views = (dbData.movies[code].views || 0) + 1;
    await saveToFile();
  }
}

async function deleteMovie(code) {
  if (dbData.movies[code]) {
    delete dbData.movies[code];
    await saveToFile();
  }
}

async function getMoviesCount() {
  return Object.keys(dbData.movies).length;
}

// Channel funksiyalari
async function addChannel(telegramId, username, inviteLink, title) {
  dbData.channels[telegramId] = {
    telegram_id: telegramId,
    username,
    invite_link: inviteLink,
    title
  };
  await saveToFile();
}

async function deleteChannel(telegramId) {
  if (dbData.channels[telegramId]) {
    delete dbData.channels[telegramId];
    await saveToFile();
  }
}

async function getChannels() {
  return Object.values(dbData.channels);
}

// Yuklashlar statistikasi
async function logDownload(telegramId, movieCode) {
  dbData.downloads.push({
    telegram_id: Number(telegramId),
    movie_code: movieCode,
    downloaded_at: new Date().toISOString()
  });
  await incrementMovieViews(movieCode);
  await saveToFile();
}

async function getDownloadsCount() {
  return dbData.downloads.length;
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
