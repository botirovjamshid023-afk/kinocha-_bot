const { Telegraf, Markup } = require('telegraf');
require('dotenv').config();
const db = require('./database');

const token = process.env.BOT_TOKEN;
if (!token) {
  console.error("Xatolik: .env faylida BOT_TOKEN topilmadi!");
  process.exit(1);
}

const bot = new Telegraf(token);

// Admin ID'larini olish
const adminIds = process.env.ADMIN_CHAT_ID 
  ? process.env.ADMIN_CHAT_ID.split(',').map(id => id.trim()) 
  : [];

function isAdmin(userId) {
  return adminIds.includes(String(userId));
}

// In-memory foydalanuvchilar holati (states)
const userStates = new Map();

// Admin klaviaturasi
const adminKeyboard = Markup.keyboard([
  ['➕ Kino qo\'shish', '❌ Kino o\'chirish'],
  ['🔗 Kanallarni sozlash', '📊 Statistika'],
  ['📢 Reklama yuborish', '🏠 Asosiy menyu']
]).resize();

// Foydalanuvchining obunasini tekshirish
async function checkUserSubscription(ctx, userId) {
  const channels = await db.getChannels();
  if (channels.length === 0) return []; // Kanallar yo'q bo'lsa, obuna talab qilinmaydi

  const unsubscribed = [];
  for (const channel of channels) {
    // Agar bu Instagram yoki boshqa tashqi havola bo'lsa (Telegram ID emas)
    if (!channel.telegram_id.startsWith('@') && !channel.telegram_id.startsWith('-')) {
      continue; // Uni API orqali tekshirib bo'lmaydi, keyinroq qo'shib qo'yamiz
    }

    try {
      const member = await ctx.telegram.getChatMember(channel.telegram_id, userId);
      const allowed = ['member', 'administrator', 'creator'].includes(member.status);
      if (!allowed) {
        unsubscribed.push(channel);
      }
    } catch (err) {
      console.error(`Obunani tekshirishda xatolik (${channel.telegram_id}):`, err.message);
      // Agar bot kanalda admin bo'lmasa yoki kanal topilmasa, tekshirish o'tmagan hisoblanadi
      unsubscribed.push(channel);
    }
  }

  // Agar foydalanuvchi kamida bitta Telegram kanaliga a'zo bo'lmagan bo'lsa,
  // barcha tashqi havolalarni (Instagram va h.k.) ham obuna bo'lish tugmalariga qo'shib yuboramiz
  if (unsubscribed.length > 0) {
    const nonTelegram = channels.filter(ch => !ch.telegram_id.startsWith('@') && !ch.telegram_id.startsWith('-'));
    return [...unsubscribed, ...nonTelegram];
  }

  return [];
}

// Havolalarni tozalash va to'g'ri t.me formatiga keltirish
function cleanTelegramLink(link) {
  if (!link) return '';
  let clean = link.trim();
  
  // Bo'shliqlarni butunlay olib tashlash
  clean = clean.replace(/\s+/g, '');
  
  // Trailing slashlarni olib tashlash
  clean = clean.replace(/\/+$/, '');
  
  // Agar tg:// formatda bo'lsa, t.me ga o'tkazish
  if (clean.startsWith('tg://resolve?domain=')) {
    const domain = clean.replace('tg://resolve?domain=', '');
    return `https://t.me/${domain}`;
  }
  if (clean.startsWith('tg://join?invite=')) {
    const hash = clean.replace('tg://join?invite=', '');
    return `https://t.me/+${hash}`;
  }
  
  // Havolani to'g'ri t.me formatiga keltirish
  if (!clean.startsWith('http://') && !clean.startsWith('https://')) {
    if (clean.startsWith('t.me/')) {
      clean = 'https://' + clean;
    } else if (clean.startsWith('@')) {
      clean = 'https://t.me/' + clean.substring(1);
    } else {
      clean = 'https://t.me/' + clean;
    }
  }
  
  return clean;
}

// Obuna bo'lmagan foydalanuvchiga tugmalarni yuborish
async function sendSubscriptionPrompt(ctx, unsubscribed) {
  const keyboard = [];
  unsubscribed.forEach((channel, index) => {
    const appLink = cleanTelegramLink(channel.invite_link);
    keyboard.push([
      Markup.button.url(channel.title || `Kanal #${index + 1}`, appLink)
    ]);
  });
  keyboard.push([Markup.button.callback('Tasdiqlash ✅', 'verify_subscription')]);

  const text = "👋 Botdan foydalanish uchun iltimos, quyidagi homiy kanallarimizga a'zo bo'ling, so'ngra **\"Tasdiqlash\"** tugmasini bosing.";
  
  return ctx.reply(text, Markup.inlineKeyboard(keyboard));
}

// Kinoni yuborish funksiyasi
async function sendMovieByCode(ctx, code) {
  const movie = await db.getMovie(code);
  if (!movie) {
    return ctx.reply(`❌ <b>${code}</b> kodli kino topilmadi. Iltimos, kodni to'g'ri kiriting.`, { parse_mode: 'HTML' });
  }

  // Yuklash statistikasini qayd etish
  await db.logDownload(ctx.from.id, code);
  
  // Yangilangan yuklashlar sonini olish (movie.views + 1)
  const updatedMovie = await db.getMovie(code);
  const views = updatedMovie ? updatedMovie.views : movie.views;

  const botUsername = ctx.botInfo.username;
  const shareLink = `https://t.me/share/url?url=https://t.me/${botUsername}?start=${movie.code}&text=Kino kodi: ${movie.code}. Ushbu kinoni ko'rish uchun botga kiring!`;

  const caption = 
    `🎬 <b>Film nomi</b>: ${movie.title}\n` +
    `💿 <b>Sifati</b>: ${movie.quality}\n` +
    `📥 <b>Yuklab olishlar</b>: ${views} marta\n\n` +
    `🤖 @${botUsername} - barcha kinolar bizda!`;

  const inlineKeyboard = Markup.inlineKeyboard([
    [Markup.button.url('Do\'stlarga ulashish 🚀', shareLink)]
  ]);

  try {
    if (movie.file_type === 'document') {
      await ctx.replyWithDocument(movie.file_id, { caption, reply_markup: inlineKeyboard.reply_markup, parse_mode: 'HTML' });
    } else {
      await ctx.replyWithVideo(movie.file_id, { caption, reply_markup: inlineKeyboard.reply_markup, parse_mode: 'HTML' });
    }
  } catch (err) {
    console.error("Kinoni yuborishda xatolik:", err);
    await ctx.reply("❌ Kinoni yuborishda muammo yuzaga keldi. Fayl o'chirib yuborilgan yoki yaroqsiz bo'lishi mumkin.");
  }
}

// Start komandasi
bot.start(async (ctx) => {
  const userId = ctx.from.id;
  const username = ctx.from.username || '';
  const firstName = ctx.from.first_name || '';

  // Foydalanuvchini bazaga yozish
  await db.saveUser(userId, username, firstName);

  const payload = ctx.startPayload; // Deep linking orqali kelgan kino kodi

  const unsubscribed = await checkUserSubscription(ctx, userId);
  if (unsubscribed.length > 0) {
    // Agar obuna bo'lmagan bo'lsa va kod yuborgan bo'lsa, uni eslab qolamiz
    if (payload) {
      userStates.set(userId, { pendingMovieCode: payload });
    }
    return sendSubscriptionPrompt(ctx, unsubscribed);
  }

  if (payload) {
    return sendMovieByCode(ctx, payload);
  }

  if (isAdmin(userId)) {
    return ctx.reply("Xush kelibsiz, Admin! 👑\nQuyidagi menyudan foydalaning:", adminKeyboard);
  } else {
    return ctx.reply("Xush kelibsiz! Botga kino kodini yuboring va kinoni oling. 🎬");
  }
});

// Obunani tasdiqlash tugmasi bosilganda
bot.action('verify_subscription', async (ctx) => {
  const userId = ctx.from.id;
  const unsubscribed = await checkUserSubscription(ctx, userId);

  if (unsubscribed.length > 0) {
    return ctx.answerCbQuery("⚠️ Siz hali barcha kanallarga a'zo bo'lmadingiz!", { show_alert: true });
  }

  await ctx.answerCbQuery("Muvaffaqiyatli tasdiqlandi! 🎉");
  await ctx.deleteMessage().catch(() => {});

  // Eslab qolingan kino kodi borligini tekshirish
  const state = userStates.get(userId);
  if (state && state.pendingMovieCode) {
    const code = state.pendingMovieCode;
    userStates.delete(userId);
    return sendMovieByCode(ctx, code);
  }

  if (isAdmin(userId)) {
    return ctx.reply("Muvaffaqiyatli tasdiqlandi! Admin panel ochildi.", adminKeyboard);
  } else {
    return ctx.reply("Muvaffaqiyatli tasdiqlandi! Botga kino kodini yuborishingiz mumkin. 🎬");
  }
});

// Admin callback'lari
bot.action('admin_add_channel', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("Ruxsat berilmagan!");
  userStates.set(ctx.from.id, { step: 'ADD_CHANNEL_WAITING_ID' });
  await ctx.answerCbQuery();
  await ctx.reply("Kanal ID yoki usernamesini yuboring (masalan: `-100123456789` yoki `@kanal_username`):\n\nBekor qilish uchun /cancel ni bosing.");
});

bot.action('admin_list_channels', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("Ruxsat berilmagan!");
  await ctx.answerCbQuery();
  const channels = await db.getChannels();
  if (channels.length === 0) {
    return ctx.reply("Hozircha majburiy obuna kanallari qo'shilmagan.");
  }
  let listText = "🔗 <b>Majburiy obuna kanallari:</b>\n\n";
  channels.forEach((ch, index) => {
    listText += `${index + 1}. <b>${ch.title}</b> (${ch.telegram_id}) - <a href="${ch.invite_link}">Havola</a>\n`;
  });
  await ctx.reply(listText, { parse_mode: 'HTML', disable_web_page_preview: true });
});

bot.action('admin_delete_channel_list', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("Ruxsat berilmagan!");
  await ctx.answerCbQuery();
  const channels = await db.getChannels();
  if (channels.length === 0) {
    return ctx.reply("O'chirish uchun kanallar mavjud emas.");
  }

  const keyboard = channels.map(ch => [
    Markup.button.callback(`❌ ${ch.title}`, `admin_del_${ch.telegram_id}`)
  ]);
  
  await ctx.reply("O'chirmoqchi bo'lgan kanalni tanlang:", Markup.inlineKeyboard(keyboard));
});

// Kanal o'chirish callback action'ini qayta ishlash
bot.action(/^admin_del_(.+)$/, async (ctx) => {
  if (!isAdmin(ctx.from.id)) return ctx.answerCbQuery("Ruxsat berilmagan!");
  const channelId = ctx.match[1];
  await db.deleteChannel(channelId);
  await ctx.answerCbQuery("Kanal muvaffaqiyatli o'chirildi!");
  await ctx.deleteMessage().catch(() => {});
  await ctx.reply("Kanal majburiy obunadan olib tashlandi. 🗑️");
});

// /cancel komandasi
bot.command('cancel', async (ctx) => {
  const userId = ctx.from.id;
  if (userStates.has(userId)) {
    userStates.delete(userId);
    return ctx.reply("Amal bekor qilindi. ❌", isAdmin(userId) ? adminKeyboard : undefined);
  }
  return ctx.reply("Bekor qilinadigan faol amal yo'q.");
});

// Admin tugmalari bosilganda (Reply keyboard text)
bot.hears('➕ Kino qo\'shish', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  userStates.set(ctx.from.id, { step: 'ADD_MOVIE_WAITING_VIDEO' });
  await ctx.reply("Kino videosini yuboring (video yoki hujjat ko'rinishida):\n\nBekor qilish uchun /cancel");
});

bot.hears('❌ Kino o\'chirish', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  userStates.set(ctx.from.id, { step: 'DELETE_MOVIE_WAITING_CODE' });
  await ctx.reply("O'chirmoqchi bo'lgan kino kodini kiriting:\n\nBekor qilish uchun /cancel");
});

bot.hears('🔗 Kanallarni sozlash', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const keyboard = Markup.inlineKeyboard([
    [Markup.button.callback('➕ Kanal qo\'shish', 'admin_add_channel')],
    [Markup.button.callback('❌ Kanal o\'chirish', 'admin_delete_channel_list')],
    [Markup.button.callback('📋 Kanallar ro\'yxati', 'admin_list_channels')]
  ]);
  await ctx.reply("Majburiy obuna kanallarini boshqarish:", keyboard);
});

bot.hears('📊 Statistika', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  const stats = await db.getStats();
  const text = 
    `📊 <b>Bot Statistikasi:</b>\n\n` +
    `👤 <b>Jami foydalanuvchilar</b>: ${stats.users} ta\n` +
    `🎬 <b>Jami kinolar</b>: ${stats.movies} ta\n` +
    `📥 <b>Jami yuklab olishlar</b>: ${stats.downloads} marta`;
  await ctx.reply(text, { parse_mode: 'HTML' });
});

bot.hears('📢 Reklama yuborish', async (ctx) => {
  if (!isAdmin(ctx.from.id)) return;
  userStates.set(ctx.from.id, { step: 'BROADCAST_WAITING_MESSAGE' });
  await ctx.reply("Reklama xabarini yuboring (rasm, video, matn bo'lishi mumkin):\n\nBekor qilish uchun /cancel");
});

bot.hears('🏠 Asosiy menyu', async (ctx) => {
  const userId = ctx.from.id;
  userStates.delete(userId);
  if (isAdmin(userId)) {
    return ctx.reply("Admin menyusi:", adminKeyboard);
  } else {
    return ctx.reply("Botdan foydalanish uchun kino kodini kiriting. 🎬");
  }
});

// Barcha xabarlarni qayta ishlash
bot.on('message', async (ctx) => {
  const userId = ctx.from.id;
  const state = userStates.get(userId);

  // 1. Admin oqimlarini tekshirish
  if (isAdmin(userId) && state && state.step) {
    const text = ctx.message.text;

    // Bekor qilish komandasi kelgan bo'lsa, bu yerda to'xtatamiz
    if (text === '/cancel' || text === '🏠 Asosiy menyu') {
      userStates.delete(userId);
      return ctx.reply("Amal bekor qilindi.", adminKeyboard);
    }

    switch (state.step) {
      case 'ADD_MOVIE_WAITING_VIDEO':
        let fileId = '';
        let fileType = 'video';

        if (ctx.message.video) {
          fileId = ctx.message.video.file_id;
          fileType = 'video';
        } else if (ctx.message.document) {
          fileId = ctx.message.document.file_id;
          fileType = 'document';
        } else {
          return ctx.reply("⚠️ Iltimos, faqat video yoki hujjat (fayl) ko'rinishida yuboring!");
        }

        userStates.set(userId, { step: 'ADD_MOVIE_WAITING_CODE', fileId, fileType });
        return ctx.reply("Kino kodini kiriting (masalan: 55):");

      case 'ADD_MOVIE_WAITING_CODE':
        if (!text) return ctx.reply("Kino kodi matn ko'rinishida bo'lishi kerak. Iltimos, kodni kiriting:");
        // Kodni saqlash
        state.code = text.trim();
        state.step = 'ADD_MOVIE_WAITING_TITLE';
        userStates.set(userId, state);
        return ctx.reply("Kino nomini kiriting:");

      case 'ADD_MOVIE_WAITING_TITLE':
        if (!text) return ctx.reply("Kino nomi matn ko'rinishida bo'lishi kerak. Iltimos, nomini kiriting:");
        state.title = text.trim();
        state.step = 'ADD_MOVIE_WAITING_QUALITY';
        userStates.set(userId, state);
        return ctx.reply("Kino sifatini kiriting (masalan: 1080p, 720p):");

      case 'ADD_MOVIE_WAITING_QUALITY':
        if (!text) return ctx.reply("Kino sifati matn ko'rinishida bo'lishi kerak. Iltimos, sifatini kiriting:");
        const quality = text.trim();
        
        try {
          await db.addMovie(state.code, state.title, quality, state.fileId, state.fileType);
          userStates.delete(userId);
          return ctx.reply(`✅ Kino muvaffaqiyatli saqlandi!\n\nKod: ${state.code}\nNomi: ${state.title}\nSifati: ${quality}`, adminKeyboard);
        } catch (err) {
          console.error("Kino qo'shishda xatolik:", err);
          userStates.delete(userId);
          return ctx.reply("❌ Kinoni saqlashda xatolik yuz berdi. Baza bilan muammo bo'lishi mumkin.", adminKeyboard);
        }

      case 'DELETE_MOVIE_WAITING_CODE':
        if (!text) return ctx.reply("Kino kodini matn ko'rinishida kiriting:");
        const codeToDelete = text.trim();
        const movie = await db.getMovie(codeToDelete);
        if (!movie) {
          userStates.delete(userId);
          return ctx.reply("❌ Bunday kodli kino topilmadi.", adminKeyboard);
        }
        await db.deleteMovie(codeToDelete);
        userStates.delete(userId);
        return ctx.reply(`🗑️ ${codeToDelete} kodli kino muvaffaqiyatli o'chirildi!`, adminKeyboard);

      case 'ADD_CHANNEL_WAITING_ID':
        if (!text) return ctx.reply("Kanal ID yoki username'ini kiriting:");
        let inputId = text.trim();
        const linkMatch = inputId.match(/^(?:https?:\/\/)?t\.me\/([a-zA-Z0-9_]{5,})(?:\/)?$/i);
        if (linkMatch) {
          inputId = '@' + linkMatch[1];
        }
        state.channelId = inputId;
        state.step = 'ADD_CHANNEL_WAITING_TITLE';
        userStates.set(userId, state);
        return ctx.reply("Kanal nomini kiriting (Tugmada chiqadigan matn, masalan: Premyeralar kanali):");

      case 'ADD_CHANNEL_WAITING_TITLE':
        if (!text) return ctx.reply("Kanal nomini kiriting:");
        state.title = text.trim();
        state.step = 'ADD_CHANNEL_WAITING_LINK';
        userStates.set(userId, state);
        return ctx.reply("Kanalga havola (invite link) yuboring (masalan: https://t.me/...):");

      case 'ADD_CHANNEL_WAITING_LINK':
        if (!text) return ctx.reply("Havolani kiriting:");
        const inviteLink = text.trim();
        
        try {
          // Username'ni aniqlash
          let username = '';
          if (state.channelId.startsWith('@')) {
            username = state.channelId;
          } else {
            username = state.channelId; // Fallback
          }

          await db.addChannel(state.channelId, username, inviteLink, state.title);
          userStates.delete(userId);
          return ctx.reply("✅ Kanal majburiy obunalar ro'yxatiga qo'shildi!", adminKeyboard);
        } catch (err) {
          console.error("Kanal qo'shishda xatolik:", err);
          userStates.delete(userId);
          return ctx.reply("❌ Kanalni qo'shishda xatolik yuz berdi. Baza yoki ID takrorlangan bo'lishi mumkin.", adminKeyboard);
        }

      case 'BROADCAST_WAITING_MESSAGE':
        userStates.delete(userId);
        await ctx.reply("📢 Reklama yuborish boshlandi. Bu biroz vaqt olishi mumkin...");
        
        const allUsers = await db.getAllUsers();
        let successCount = 0;
        let failCount = 0;

        for (const user of allUsers) {
          // O'ziga qayta yubormaslik (ixtiyoriy)
          try {
            await ctx.telegram.copyMessage(user.telegram_id, ctx.chat.id, ctx.message.message_id);
            successCount++;
            // Telegram API limitlarini buzmaslik uchun kichik kechikish
            await new Promise(r => setTimeout(r, 50)); 
          } catch (err) {
            console.error(`Reklama yuborilmadi (${user.telegram_id}):`, err.message);
            failCount++;
          }
        }

        return ctx.reply(`📢 Reklama tarqatish yakunlandi!\n\n✅ Muvaffaqiyatli: ${successCount}\n❌ Muqobil xatoliklar: ${failCount}`, adminKeyboard);

      default:
        userStates.delete(userId);
    }
  }

  // 2. Foydalanuvchi obunasini tekshirish
  const unsubscribed = await checkUserSubscription(ctx, userId);
  if (unsubscribed.length > 0) {
    // Agar matn kino kodi bo'lishi mumkin bo'lsa va foydalanuvchi obuna bo'lmasa, kodni eslab qolamiz
    const messageText = ctx.message.text ? ctx.message.text.trim() : '';
    if (messageText && !messageText.startsWith('/')) {
      userStates.set(userId, { pendingMovieCode: messageText });
    }
    return sendSubscriptionPrompt(ctx, unsubscribed);
  }

  // 3. Obunadan o'tgan foydalanuvchi uchun kino kodini qayta ishlash
  const messageText = ctx.message.text ? ctx.message.text.trim() : '';
  if (messageText) {
    if (messageText.startsWith('/')) return; // Komandalar alohida boshqariladi
    
    // Kino kodini yuborish
    return sendMovieByCode(ctx, messageText);
  }
});

// Botni ishga tushirish funksiyasi
async function startBot() {
  try {
    await db.initDatabase();
    console.log("Telegram API ga ulanish boshlandi (bot.launch)...");
    await bot.launch();
    console.log("Bot muvaffaqiyatli ishga tushdi! @kin0cha_bot");
  } catch (err) {
    console.error("Botni ishga tushirishda xatolik:", err);
  }
}

startBot();

// Graceful stop
process.once('SIGINT', () => bot.stop('SIGINT'));
process.once('SIGTERM', () => bot.stop('SIGTERM'));

// Prevent process from crashing on unhandled network errors/timeouts
process.on('unhandledRejection', (reason, promise) => {
  console.error('Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('Uncaught Exception thrown:', err);
});

