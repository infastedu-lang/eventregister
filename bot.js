
require('dotenv').config();

const { Telegraf, Markup } = require('telegraf');
const fs = require('fs');
const path = require('path');

// ==========================================
// 1. BOT SOZLAMALARI
// ==========================================

const BOT_TOKEN = process.env.BOT_TOKEN;
const ADMIN_GROUP_ID = process.env.ADMIN_GROUP_ID;

const ADMIN_IDS = (process.env.ADMIN_IDS || '')
  .split(',')
  .map(id => Number(id.trim()))
  .filter(id => Number.isFinite(id) && id > 0);

if (!BOT_TOKEN || !ADMIN_GROUP_ID) {
  console.error('❌ BOT_TOKEN yoki ADMIN_GROUP_ID topilmadi!');
  if (require.main === module) process.exit(1);
  throw new Error('BOT_TOKEN va ADMIN_GROUP_ID environment variablelari kerak.');
}

const bot = new Telegraf(BOT_TOKEN);

// Vercel's deployment filesystem is read-only. /tmp avoids crashing the
// function, though it is temporary and must not be used as durable storage.
const DATA_FILE = process.env.VERCEL
  ? path.join('/tmp', 'eventregister-data.json')
  : path.join(__dirname, 'data.json');
const userSessions = new Map();

// ==========================================
// 2. TADBIRLAR
// ==========================================

const EVENTS = [
  {
    id: 'infast_cyber_day_2026',
    name: 'INFAST CYBER DAY 2026',
    date: '7-dekabr, dushanba',
    time: '14:00',
    location: 'InFast IT-Academy',
    limit: 30,
    active: true
  }
];

// ==========================================
// 3. JSON MA'LUMOTLAR SAQLASH
// ==========================================

let writeQueue = Promise.resolve();

function initDatabase() {
  if (!fs.existsSync(DATA_FILE)) {
    fs.writeFileSync(
      DATA_FILE,
      JSON.stringify({ registrations: [] }, null, 2),
      'utf8'
    );
  }
}

function readData() {
  try {
    initDatabase();

    const data = JSON.parse(
      fs.readFileSync(DATA_FILE, 'utf8')
    );

    return {
      registrations: Array.isArray(data.registrations)
        ? data.registrations
        : []
    };

  } catch (error) {
    console.error('JSON o‘qishda xatolik:', error);
    return { registrations: [] };
  }
}

function executeWithLock(task) {
  const result = writeQueue.then(async () => {
    const data = readData();
    const result = await task(data);

    fs.writeFileSync(
      DATA_FILE,
      JSON.stringify(data, null, 2),
      'utf8'
    );

    return result;
  });

  writeQueue = result.catch(error => {
    console.error('Ma’lumot saqlashda xatolik:', error);
  });

  return result;
}

initDatabase();

// ==========================================
// 4. YORDAMCHI FUNKSIYALAR
// ==========================================

function escapeHTML(value) {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function normalizePhone(phone) {
  const digits = String(phone).replace(/\D/g, '');

  if (digits.startsWith('998')) {
    return `+${digits}`;
  }

  return `+998${digits}`;
}

function formatDateTime() {
  return new Intl.DateTimeFormat('uz-UZ', {
    timeZone: 'Asia/Tashkent',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false
  }).format(new Date());
}

async function isAdmin(ctx) {
  const userId = ctx.from?.id;

  if (!userId) return false;

  if (ADMIN_IDS.includes(userId)) {
    return true;
  }

  try {
    const member = await ctx.telegram.getChatMember(
      ADMIN_GROUP_ID,
      userId
    );

    return ['creator', 'administrator'].includes(member.status);

  } catch (error) {
    return false;
  }
}

// ==========================================
// 5. GURUHGA YUBORILADIGAN XABAR
// ==========================================

function buildGroupMessageText(reg, eventName) {
  let status = '⏳ KUTILMOQDA';

  if (reg.status === 'Keldi') {
    status = `✅ KELDI (${escapeHTML(reg.markedBy)})`;
  }

  if (reg.status === 'Kelmadi') {
    status = `❌ KELMADI (${escapeHTML(reg.markedBy)})`;
  }

  return (
    `🆕 <b>YANGI ISHTIROKCHI</b>\n\n` +
    `🎫 <b>Tadbir:</b> ${escapeHTML(eventName)}\n` +
    `👤 <b>Ism familiya:</b> ${escapeHTML(reg.fullName)}\n` +
    `📞 <b>Telefon:</b> ${escapeHTML(reg.phone)}\n` +
    `🎓 <b>InFast o‘quvchisi:</b> ${reg.isStudent ? 'Ha' : 'Yo‘q'}\n` +
    `🆔 <b>Telegram ID:</b> <code>${reg.telegramId}</code>\n` +
    `📅 <b>Ro‘yxatdan o‘tgan:</b> ${escapeHTML(reg.registeredAt)}\n\n` +
    `<b>Davomat:</b> ${status}`
  );
}

function getAttendanceKeyboard(regId) {
  return Markup.inlineKeyboard([
    [
      Markup.button.callback(
        '✅ KELDI',
        `att:keldi:${regId}`
      ),
      Markup.button.callback(
        '❌ KELMADI',
        `att:kelmadi:${regId}`
      )
    ]
  ]);
}

// ==========================================
// 6. START
// ==========================================

bot.start(async (ctx) => {
  if (ctx.chat.type !== 'private') return;

  userSessions.delete(ctx.from.id);

  await ctx.reply(
    `Assalomu alaykum! 👋\n\n` +
    `INFAST IT-ACADEMY tadbirlariga ro‘yxatdan o‘tish botiga xush kelibsiz!\n\n` +
    `Tadbirda ishtirok etish uchun quyidagi tugmani bosing.`,
    Markup.keyboard([
      ['🚀 Ro‘yxatdan o‘tish']
    ]).resize()
  );
});

// ==========================================
// 7. RO'YXATDAN O'TISHNI BOSHLASH
// ==========================================

bot.hears('🚀 Ro‘yxatdan o‘tish', async (ctx) => {
  if (ctx.chat.type !== 'private') return;

  const activeEvents = EVENTS.filter(event => event.active);

  if (activeEvents.length === 0) {
    return ctx.reply('Hozircha faol tadbirlar mavjud emas!');
  }

  userSessions.set(ctx.from.id, {
    step: 'PHONE'
  });

  await ctx.reply(
    '📱 Telefon raqamingizni yuboring:',
    Markup.keyboard([
      [
        Markup.button.contactRequest(
          '📱 Telefon raqamni yuborish'
        )
      ]
    ]).resize()
  );
});

// ==========================================
// 8. TELEFON RAQAMNI QABUL QILISH
// ==========================================

bot.on('contact', async (ctx) => {
  if (ctx.chat.type !== 'private') return;

  const session = userSessions.get(ctx.from.id);

  if (!session || session.step !== 'PHONE') return;

  const contact = ctx.message.contact;

  if (contact.user_id !== ctx.from.id) {
    return ctx.reply(
      '⚠️ Iltimos, faqat o‘zingizning telefon raqamingizni yuboring!'
    );
  }

  session.phone = normalizePhone(contact.phone_number);
  session.step = 'FULL_NAME';

  userSessions.set(ctx.from.id, session);

  await ctx.reply(
    '👤 Ism va familiyangizni kiriting:',
    Markup.removeKeyboard()
  );
});

// ==========================================
// 9. MATNLI XABARLARNI QAYTA ISHLASH
// ==========================================

bot.on('text', async (ctx) => {
  if (ctx.chat.type !== 'private') return;

  const text = ctx.message.text.trim();

  if (text.startsWith('/')) return;

  const session = userSessions.get(ctx.from.id);

  if (!session) {
    return ctx.reply(
      'Ro‘yxatdan o‘tish uchun /start tugmasini bosing.'
    );
  }

  // ----------------------------------------
  // 1. TELEFON BOSQICHI
  // ----------------------------------------

  if (session.step === 'PHONE') {
    return ctx.reply(
      '⚠️ Telefon raqamingizni pastdagi tugma orqali yuboring!'
    );
  }

  // ----------------------------------------
  // 2. ISM VA FAMILIYA
  // ----------------------------------------

  if (session.step === 'FULL_NAME') {
    if (
      text.length < 3 ||
      text.length > 60 ||
      !/[a-zA-Zа-яА-ЯёЁўғқҳЎҒҚҲ]/i.test(text)
    ) {
      return ctx.reply(
        '⚠️ Iltimos, to‘g‘ri ism va familiya kiriting!'
      );
    }

    session.fullName = text;
    session.step = 'IS_STUDENT';

    userSessions.set(ctx.from.id, session);

    return ctx.reply(
      '🎓 Siz InFast IT-Academy’da o‘qiysizmi?',
      Markup.keyboard([
        ['✅ Ha, o‘qiyman'],
        ['❌ Yo‘q, mehmonman']
      ]).resize()
    );
  }

  // ----------------------------------------
  // 3. O'QUVCHI YOKI MEHMON
  // ----------------------------------------

  if (session.step === 'IS_STUDENT') {
    if (text === '✅ Ha, o‘qiyman') {
      session.isStudent = true;

    } else if (text === '❌ Yo‘q, mehmonman') {
      session.isStudent = false;

    } else {
      return ctx.reply(
        'Iltimos, quyidagi tugmalardan birini tanlang!'
      );
    }

    const activeEvents = EVENTS.filter(event => event.active);

    if (activeEvents.length === 0) {
      userSessions.delete(ctx.from.id);

      return ctx.reply(
        'Hozircha faol tadbir mavjud emas.',
        Markup.removeKeyboard()
      );
    }

    session.step = 'SELECT_EVENT';

    userSessions.set(ctx.from.id, session);

    const buttons = activeEvents.map(event => [event.name]);

    return ctx.reply(
      '🎫 Qaysi tadbirda ishtirok etmoqchisiz?',
      Markup.keyboard(buttons).resize()
    );
  }

  // ----------------------------------------
  // 4. TADBIR TANLASH
  // ----------------------------------------

  if (session.step === 'SELECT_EVENT') {
    const event = EVENTS.find(
      item => item.active && item.name === text
    );

    if (!event) {
      return ctx.reply(
        'Iltimos, ro‘yxatdagi tadbirlardan birini tanlang!'
      );
    }

    session.eventId = event.id;
    session.step = 'CONFIRM';

    userSessions.set(ctx.from.id, session);

    const summary =
      `📋 <b>MA'LUMOTLARINGIZNI TEKSHIRING</b>\n\n` +
      `👤 <b>Ism familiya:</b> ${escapeHTML(session.fullName)}\n` +
      `📞 <b>Telefon:</b> ${escapeHTML(session.phone)}\n` +
      `🎓 <b>O‘quvchi:</b> ${session.isStudent ? 'Ha' : 'Yo‘q'}\n` +
      `🎫 <b>Tadbir:</b> ${escapeHTML(event.name)}`;

    return ctx.reply(summary, {
      parse_mode: 'HTML',
      ...Markup.keyboard([
        ['✅ Ro‘yxatdan o‘tish'],
        ['🔙 Ortga']
      ]).resize()
    });
  }

  // ----------------------------------------
  // 5. TASDIQLASH
  // ----------------------------------------

  if (session.step === 'CONFIRM') {

    // Ortga qaytish
    if (text === '🔙 Ortga') {
      const activeEvents = EVENTS.filter(event => event.active);

      session.step = 'SELECT_EVENT';

      userSessions.set(ctx.from.id, session);

      const buttons = activeEvents.map(event => [event.name]);

      return ctx.reply(
        '🎫 Qaysi tadbirda ishtirok etmoqchisiz?',
        Markup.keyboard(buttons).resize()
      );
    }

    if (text !== '✅ Ro‘yxatdan o‘tish') {
      return ctx.reply(
        'Iltimos, tasdiqlash yoki ortga qaytish tugmasini bosing!'
      );
    }

    const event = EVENTS.find(
      item => item.id === session.eventId && item.active
    );

    if (!event) {
      userSessions.delete(ctx.from.id);

      return ctx.reply(
        'Tadbir faol emas!',
        Markup.removeKeyboard()
      );
    }

    // --------------------------------------
    // MA'LUMOTNI TEKSHIRISH VA SAQLASH
    // --------------------------------------

    const outcome = await executeWithLock(async (data) => {
      const eventRegs = data.registrations.filter(
        reg => reg.eventId === event.id
      );

      // Telegram ID tekshirish
      if (eventRegs.some(reg => reg.telegramId === ctx.from.id)) {
        return {
          ok: false,
          reason: 'ALREADY_REGISTERED'
        };
      }

      // Telefon raqam tekshirish
      if (eventRegs.some(reg => reg.phone === session.phone)) {
        return {
          ok: false,
          reason: 'PHONE_EXISTS'
        };
      }

      // Joylar sonini tekshirish
      if (eventRegs.length >= event.limit) {
        return {
          ok: false,
          reason: 'FULL'
        };
      }

      const newReg = {
        id: `${Date.now()}_${ctx.from.id}`,
        telegramId: ctx.from.id,
        fullName: session.fullName,
        phone: session.phone,
        isStudent: session.isStudent,
        eventId: event.id,
        registeredAt: formatDateTime(),
        status: 'Kutilmoqda',
        markedBy: null,
        groupMessageId: null
      };

      data.registrations.push(newReg);

      return {
        ok: true,
        reg: newReg
      };
    });

    userSessions.delete(ctx.from.id);

    if (!outcome.ok) {
      if (
        outcome.reason === 'ALREADY_REGISTERED' ||
        outcome.reason === 'PHONE_EXISTS'
      ) {
        return ctx.reply(
          '⚠️ Siz ushbu tadbirga avval ro‘yxatdan o‘tgansiz!',
          Markup.keyboard([
            ['🚀 Ro‘yxatdan o‘tish']
          ]).resize()
        );
      }

      if (outcome.reason === 'FULL') {
        return ctx.reply(
          '😔 Afsuski, ushbu tadbir uchun barcha joylar to‘lgan!',
          Markup.removeKeyboard()
        );
      }

      return ctx.reply('Xatolik yuz berdi. Qayta urinib ko‘ring.');
    }

    // --------------------------------------
    // ADMIN GURUHGA YUBORISH
    // --------------------------------------

    try {
      const sentMsg = await ctx.telegram.sendMessage(
        ADMIN_GROUP_ID,
        buildGroupMessageText(outcome.reg, event.name),
        {
          parse_mode: 'HTML',
          ...getAttendanceKeyboard(outcome.reg.id)
        }
      );

      // Guruhdagi xabar ID sini saqlash
      await executeWithLock(async (data) => {
        const reg = data.registrations.find(
          item => item.id === outcome.reg.id
        );

        if (reg) {
          reg.groupMessageId = sentMsg.message_id;
        }
      });

    } catch (error) {
      console.error('Guruhga yuborishda xatolik:', error);
    }

    // --------------------------------------
    // FOYDALANUVCHIGA YAKUNIY XABAR
    // --------------------------------------

    return ctx.reply(
      `🎉 Siz muvaffaqiyatli ro‘yxatdan o‘tdingiz!\n\n` +
      `🎫 Tadbir: ${event.name}\n` +
      `📅 Sana: ${event.date}\n` +
      `🕑 Vaqt: ${event.time}\n` +
      `📍 Manzil: ${event.location}\n\n` +
      `Iltimos, tadbirga kechikmasdan keling!\n` +
      `Biz sizni kutamiz! 🧡`,
      Markup.keyboard([
        ['🚀 Ro‘yxatdan o‘tish']
      ]).resize()
    );
  }
});

// ==========================================
// 10. DAVOMAT TIZIMI
// ==========================================

bot.action(/^att:(keldi|kelmadi):(.+)$/, async (ctx) => {

  const adminCheck = await isAdmin(ctx);

  if (!adminCheck) {
    return ctx.answerCbQuery(
      '⛔️ Faqat adminlar davomatni belgilashi mumkin!',
      { show_alert: true }
    );
  }

  const actionType = ctx.match[1];
  const regId = ctx.match[2];

  const newStatus = actionType === 'keldi'
    ? 'Keldi'
    : 'Kelmadi';

  const adminName = ctx.from.username
    ? `@${ctx.from.username}`
    : (ctx.from.first_name || 'Admin');

  const updatedReg = await executeWithLock(async (data) => {
    const reg = data.registrations.find(
      item => item.id === regId
    );

    if (!reg) return null;

    reg.status = newStatus;
    reg.markedBy = adminName;

    return { ...reg };
  });

  if (!updatedReg) {
    return ctx.answerCbQuery(
      '❌ Ishtirokchi topilmadi!',
      { show_alert: true }
    );
  }

  const event = EVENTS.find(
    item => item.id === updatedReg.eventId
  );

  const eventName = event
    ? event.name
    : updatedReg.eventId;

  try {
    await ctx.editMessageText(
      buildGroupMessageText(updatedReg, eventName),
      {
        parse_mode: 'HTML',
        ...getAttendanceKeyboard(updatedReg.id)
      }
    );

    await ctx.answerCbQuery(
      `Holat yangilandi: ${newStatus}`
    );

  } catch (error) {
    console.error('Davomat yangilashda xatolik:', error);

    await ctx.answerCbQuery(
      'Holat saqlandi.'
    );
  }
});

// ==========================================
// 11. STATISTIKA (/stats)
// ==========================================

bot.command('stats', async (ctx) => {

  const adminCheck = await isAdmin(ctx);

  if (!adminCheck) {
    return ctx.reply(
      '⛔️ Ushbu buyruq faqat adminlar uchun!'
    );
  }

  const data = readData();

  if (EVENTS.length === 0) {
    return ctx.reply('Tadbirlar mavjud emas.');
  }

  let report = '📊 <b>INFAST TADBIRLARI STATISTIKASI</b>\n\n';

  for (const event of EVENTS) {
    const regs = data.registrations.filter(
      reg => reg.eventId === event.id
    );

    const total = regs.length;

    const came = regs.filter(
      reg => reg.status === 'Keldi'
    ).length;

    const notCame = regs.filter(
      reg => reg.status === 'Kelmadi'
    ).length;

    const pending = regs.filter(
      reg => reg.status === 'Kutilmoqda'
    ).length;

    const freeSlots = Math.max(
      0,
      event.limit - total
    );

    report +=
      `🎫 <b>${escapeHTML(event.name)}</b>\n\n` +
      `👥 Jami: <b>${total}</b>\n` +
      `✅ Kelganlar: <b>${came}</b>\n` +
      `❌ Kelmaganlar: <b>${notCame}</b>\n` +
      `⏳ Kutilmoqda: <b>${pending}</b>\n` +
      `🪑 Bo‘sh joylar: <b>${freeSlots}</b>\n` +
      `━━━━━━━━━━━━━━━━━━\n\n`;
  }

  return ctx.reply(report, {
    parse_mode: 'HTML'
  });
});

// ==========================================
// 12. XATOLIKLARNI USHLASH
// ==========================================

bot.catch((error, ctx) => {
  console.error(
    `❌ Bot xatoligi (${ctx.updateType}):`,
    error
  );
});

// ==========================================
// 13. BOTNI ISHGA TUSHIRISH
// ==========================================

if (require.main === module) {
bot.launch()
  .then(() => {
    console.log('🚀 INFAST EVENT BOT ISHGA TUSHDI!');
  })
  .catch(error => {
    console.error('Botni ishga tushirishda xatolik:', error);
    process.exit(1);
  });

process.once('SIGINT', () => {
  bot.stop('SIGINT');
});

process.once('SIGTERM', () => {
  bot.stop('SIGTERM');
});
}

module.exports = { bot };
