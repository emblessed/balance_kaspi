const fs = require('fs');
const path = require('path');
const express = require('express');
const cors = require('cors');
const dotenv = require('dotenv');
const multer = require('multer');
const mongoose = require('mongoose');
const pdfjsLib = require('pdfjs-dist/legacy/build/pdf.js');
const {
  identifyBank,
  parseDate,
  categoryTransform,
  parseKaspiPageRows,
} = require('./pdfScan');

const User = require('./models/User');
const Transaction = require('./models/Transaction');
const Family = require('./models/Family');
const FamilyTransaction = require('./models/FamilyTransaction');
const auth = require('./middleware/auth');
const authRoutes = require('./routes/auth');
const fileRoutes = require('./routes/files');
const transactionRoutes = require('./routes/transactions');

dotenv.config({ path: path.resolve(__dirname, './.env') });

const app = express();
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

const STANDARD_FONT_DATA_URL = path.join(
  path.dirname(require.resolve('pdfjs-dist/package.json')),
  'standard_fonts/'
);

app.use(cors({ origin: '*', exposedHeaders: ['Content-Disposition'] }));
app.use(express.json());
app.use('/api/auth', authRoutes);
app.use('/api/files', fileRoutes);
app.use('/api/transactions', transactionRoutes);

const dns = require('node:dns');

// dns
dns.setDefaultResultOrder('ipv4first');
dns.setServers(['8.8.8.8', '8.8.4.4']);

// --------------------------------------------------------------------

const getCurrentFamily = async (userId) => {
  return Family.findOne({ 'members.user': userId });
};

const removeUploadedFile = (file) => {
  if (file?.path && fs.existsSync(file.path)) {
    fs.unlinkSync(file.path);
  }
};

const getUserName = (user) => {
  if (!user) return 'Участник семьи';

  return (
    user.fullname?.trim() ||
    user.login?.trim() ||
    user.email?.trim() ||
    'Участник семьи'
  );
};

const buildUserDtoMap = (users) => {
  const map = new Map();

  for (let i = 0; i < users.length; i += 1) {
    const user = users[i];
    const id = String(user._id);
    map.set(id, {
      id,
      fullname: user.fullname || '',
      login: user.login || '',
      email: user.email || '',
      name: getUserName(user),
    });
  }

  return map;
};

const normalizeFamilyTransactionResponse = (transaction, source, userDtoMap) => {
  const rawUserId =
    transaction.userId && typeof transaction.userId === 'object'
      ? String(transaction.userId._id || '')
      : String(transaction.userId || '');

  const userDto = userDtoMap.get(rawUserId) || null;

  return {
    ...transaction,
    source,
    userId: userDto?.id || rawUserId,
    user: userDto,
    uploadedBy: userDto?.name || 'Участник семьи',
  };
};

const normalizeDateRange = (dateFrom, dateTo) => {
  if (!dateFrom && !dateTo) return null;

  const range = {};

  if (dateFrom) {
    const from = new Date(dateFrom);
    if (!Number.isNaN(from.getTime())) {
      from.setHours(0, 0, 0, 0);
      range.$gte = from;
    }
  }

  if (dateTo) {
    const to = new Date(dateTo);
    if (!Number.isNaN(to.getTime())) {
      to.setHours(23, 59, 59, 999);
      range.$lte = to;
    }
  }

  return Object.keys(range).length > 0 ? range : null;
};

const getSortValue = (item, field) => {
  const value = item[field];

  if (value === undefined || value === null) return 0;

  if (field === 'date' || field === 'createdAt' || field === 'updatedAt') {
    return value instanceof Date ? value.getTime() : new Date(value).getTime() || 0;
  }

  if (typeof value === 'number') {
    return value;
  }

  return String(value);
};

const CATEGORY_LABELS = {
  salary: 'Зарплата',
  salaries: 'Зарплата',
  income: 'Доходы',
  transfer: 'Перевод',
  transfers: 'Перевод',
  withdrawal: 'Снятие наличных',
  withdrawals: 'Снятие наличных',
  atm: 'Снятие наличных',
  refund: 'Возврат',
  refunds: 'Возврат',
  products: 'Продукты',
  product: 'Продукты',
  food: 'Еда',
  groceries: 'Продукты',
  grocery: 'Продукты',
  supermarket: 'Супермаркеты',
  supermarkets: 'Супермаркеты',
  transport: 'Транспорт',
  transportation: 'Транспорт',
  taxi: 'Такси',
  fuel: 'Топливо',
  automobile: 'Автомобиль',
  auto: 'Автомобиль',
  car: 'Автомобиль',
  cars: 'Автомобиль',
  restaurant: 'Рестораны',
  restaurants: 'Рестораны',
  cafe: 'Кафе',
  cafes: 'Кафе',
  services: 'Услуги',
  service: 'Услуги',
  utilities: 'Коммунальные услуги',
  cash: 'Наличные',
  cloth: 'Одежда',
  clothes: 'Одежда',
  clothing: 'Одежда',
  apparel: 'Одежда',
  entertainment: 'Развлечения',
  home: 'Дом',
  house: 'Дом',
  pharmacy: 'Аптеки',
  pharmacies: 'Аптеки',
  drugstore: 'Аптеки',
  medicine: 'Аптеки',
  health: 'Здоровье',
  education: 'Образование',
  shopping: 'Покупки',
  beauty: 'Красота',
  sport: 'Спорт',
  sports: 'Спорт',
  travel: 'Путешествия',
  hotel: 'Отели',
  hotels: 'Отели',
  internet: 'Интернет',
  mobile: 'Связь',
  communication: 'Связь',
  subscription: 'Подписки',
  subscriptions: 'Подписки',
  insurance: 'Страхование',
  tax: 'Налоги',
  taxes: 'Налоги',
  credits: 'Кредиты',
  credit: 'Кредиты',
  loan: 'Кредиты',
  loans: 'Кредиты',
  fees: 'Комиссии',
  fee: 'Комиссии',
  qr: 'QR',
  other: 'Другое',
  others: 'Другое',
  misc: 'Другое',
  miscellaneous: 'Другое',
};

const normalizeCategoryLabel = (value) => {
  const raw = String(value || '').trim();
  const key = raw.toLowerCase();

  if (!raw) return 'Другое';
  if (CATEGORY_LABELS[key]) return CATEGORY_LABELS[key];
  if (/^[a-z][a-z\s_-]*$/i.test(raw)) return 'Другое';

  return raw;
};

const normalizeCategoryLimit = (item) => {
  const category = normalizeCategoryLabel(item?.category);
  const limit = Number(item?.limit);

  if (!category || !Number.isFinite(limit) || limit <= 0) {
    return null;
  }

  return {
    category,
    limit: Math.round(limit * 100) / 100,
  };
};

const normalizeCategoryLimits = (limits) => {
  if (!Array.isArray(limits)) {
    return [];
  }

  const uniqueLimits = new Map();

  limits.forEach((limit) => {
    const normalizedLimit = normalizeCategoryLimit(limit);

    if (!normalizedLimit) {
      return;
    }

    uniqueLimits.set(normalizedLimit.category.toLowerCase(), normalizedLimit);
  });

  return Array.from(uniqueLimits.values())
    .slice(0, 50)
    .sort((a, b) => a.category.localeCompare(b.category, 'ru'));
};

const getCategoryLimitsDto = (family) => {
  return normalizeCategoryLimits(family?.categoryLimits || []);
};

const formatUploadSummaryMessage = (
  savedCount,
  skippedCount,
  isFamily = false,
  updatedCount = 0
) => {
  const prefix = isFamily ? 'Семейная выписка обработана' : 'Выписка обработана';

  if (savedCount === 0 && updatedCount > 0) {
    return `${prefix}: новых операций нет, обновлены категории у ${updatedCount} операций (дублей пропущено — ${skippedCount})`;
  }

  if (savedCount === 0 && skippedCount > 0) {
    return `${prefix}: новых операций нет, пропущено дублей — ${skippedCount}`;
  }

  if (skippedCount > 0) {
    return `${prefix}: добавлено новых — ${savedCount}, пропущено дублей — ${skippedCount}`;
  }

  return `${prefix}: добавлено операций — ${savedCount}`;
};

app.post('/api/transactions/upload-pdf', auth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Файл не загружен' });
    }

    const scanResult = await scanPdf(req.file.buffer, req.user.userId, {
      model: Transaction,
      scope: 'personal',
      extraFields: {},
    });

    removeUploadedFile(req.file);

    res.status(200).json({
      message: formatUploadSummaryMessage(
        scanResult.savedCount,
        scanResult.skippedCount,
        false,
        scanResult.updatedCount
      ),
      count: scanResult.savedCount,
      addedCount: scanResult.savedCount,
      updatedCount: scanResult.updatedCount || 0,
      skippedCount: scanResult.skippedCount,
      totalParsed: scanResult.totalParsed,
      scope: 'personal',
    });
  } catch (error) {
    console.error('Ошибка при загрузке и обработке PDF:', error);
    removeUploadedFile(req.file);

    res.status(500).json({
      message: 'Ошибка сервера при обработке выписки',
      error: error.message,
    });
  }
});

app.get('/api/family/transactions', auth, async (req, res) => {
  try {
    const family = await getCurrentFamily(req.user.userId);

    if (!family) {
      return res.status(400).json({ message: 'У пользователя нет семьи' });
    }

    const page = Math.max(Number(req.query.page) || 1, 1);
    const limit = Math.min(Math.max(Number(req.query.limit) || 200, 1), 5000);
    const skip = (page - 1) * limit;

    const allowedSortFields = [
      'date',
      'amount',
      'balance',
      'transactionNum',
      'createdAt',
      'updatedAt',
    ];

    const sortBy = allowedSortFields.includes(req.query.sortBy)
      ? req.query.sortBy
      : 'date';

    const order = req.query.order === 'asc' ? 1 : -1;
    const dateRange = normalizeDateRange(req.query.dateFrom, req.query.dateTo);

    const memberIds = (family.members || [])
      .map((member) => member.user)
      .filter(Boolean);

    const personalFilter = {
      userId: { $in: memberIds },
      ...(dateRange ? { date: dateRange } : {}),
    };

    const familyFilter = {
      familyId: family._id,
      ...(dateRange ? { date: dateRange } : {}),
    };

    const [memberUsers, personalTransactions, familyTransactions] = await Promise.all([
      User.find({ _id: { $in: memberIds } })
        .select('fullname login email')
        .lean(),
      Transaction.find(personalFilter).select('-__v').lean(),
      FamilyTransaction.find(familyFilter).select('-__v').lean(),
    ]);

    const userDtoMap = buildUserDtoMap(memberUsers);
    const sortable = new Array(personalTransactions.length + familyTransactions.length);
    let cursor = 0;

    for (let i = 0; i < personalTransactions.length; i += 1) {
      const normalized = normalizeFamilyTransactionResponse(
        personalTransactions[i],
        'personal',
        userDtoMap
      );
      sortable[cursor] = {
        dto: normalized,
        sortKey: getSortValue(normalized, sortBy),
        txNum: normalized.transactionNum || 0,
      };
      cursor += 1;
    }

    for (let i = 0; i < familyTransactions.length; i += 1) {
      const normalized = normalizeFamilyTransactionResponse(
        familyTransactions[i],
        'family',
        userDtoMap
      );
      sortable[cursor] = {
        dto: normalized,
        sortKey: getSortValue(normalized, sortBy),
        txNum: normalized.transactionNum || 0,
      };
      cursor += 1;
    }

    const isStringSort =
      sortable.length > 0 && typeof sortable[0].sortKey === 'string';

    sortable.sort((a, b) => {
      if (isStringSort) {
        return String(a.sortKey).localeCompare(String(b.sortKey), 'ru') * order;
      }

      const diff = (a.sortKey - b.sortKey) * order;
      if (diff !== 0) return diff;

      return (a.txNum - b.txNum) * order;
    });

    const total = sortable.length;
    const sliceEnd = Math.min(skip + limit, total);
    const data = [];

    for (let i = skip; i < sliceEnd; i += 1) {
      data.push(sortable[i].dto);
    }

    res.json({
      data,
      total,
      page,
      limit,
      totalPages: Math.max(Math.ceil(total / limit), 1),
    });
  } catch (error) {
    console.error('Ошибка загрузки семейных транзакций:', error);
    res.status(500).json({
      message: 'Ошибка сервера при загрузке семейных транзакций',
      error: error.message,
    });
  }
});

app.post('/api/family/transactions/upload-pdf', auth, upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ message: 'Файл не загружен' });
    }

    const family = await getCurrentFamily(req.user.userId);

    if (!family) {
      removeUploadedFile(req.file);
      return res.status(400).json({ message: 'Сначала создайте семью' });
    }

    const scanResult = await scanPdf(req.file.buffer, req.user.userId, {
      model: FamilyTransaction,
      scope: 'family',
      extraFields: {
        familyId: family._id,
        fileId: null,
      },
    });

    removeUploadedFile(req.file);

    res.status(200).json({
      message: formatUploadSummaryMessage(
        scanResult.savedCount,
        scanResult.skippedCount,
        true,
        scanResult.updatedCount
      ),
      count: scanResult.savedCount,
      addedCount: scanResult.savedCount,
      updatedCount: scanResult.updatedCount || 0,
      skippedCount: scanResult.skippedCount,
      totalParsed: scanResult.totalParsed,
      scope: 'family',
      familyId: family._id,
    });
  } catch (error) {
    console.error('Ошибка при загрузке и обработке семейной PDF-выписки:', error);
    removeUploadedFile(req.file);

    res.status(500).json({
      message: 'Ошибка сервера при обработке семейной выписки',
      error: error.message,
    });
  }
});

app.get('/api/family/category-limits', auth, async (req, res) => {
  try {
    const family = await getCurrentFamily(req.user.userId);

    if (!family) {
      return res.status(400).json({ message: 'У пользователя нет семьи' });
    }

    res.json({ limits: getCategoryLimitsDto(family) });
  } catch (error) {
    console.error('Ошибка загрузки лимитов категорий:', error);
    res.status(500).json({
      message: 'Ошибка сервера при загрузке лимитов категорий',
      error: error.message,
    });
  }
});

app.put('/api/family/category-limits', auth, async (req, res) => {
  try {
    const family = await getCurrentFamily(req.user.userId);

    if (!family) {
      return res.status(400).json({ message: 'У пользователя нет семьи' });
    }

    const normalizedLimits = normalizeCategoryLimits(req.body?.limits);
    family.categoryLimits = normalizedLimits;
    await family.save();

    res.json({ limits: getCategoryLimitsDto(family) });
  } catch (error) {
    console.error('Ошибка сохранения лимитов категорий:', error);
    res.status(500).json({
      message: 'Ошибка сервера при сохранении лимитов категорий',
      error: error.message,
    });
  }
});

mongoose
  .connect(process.env.MONGODB_URI || process.env.MONGO_URI, {
    compressors: ['zlib'],
  })
  .then(() => {
    console.log('Connected to MongoDB Atlas');
  })
  .catch((err) => console.error('Connection error:', err));

const toObjectIdIfValid = (value) => {
  if (!value) return value;
  if (value instanceof mongoose.Types.ObjectId) return value;
  if (typeof value === 'string' && mongoose.Types.ObjectId.isValid(value)) {
    return new mongoose.Types.ObjectId(value);
  }
  return value;
};

async function scanPdf(fileInput, userId, options = {}) {
  const rawBuffer =
    typeof fileInput === 'string'
      ? await fs.promises.readFile(fileInput)
      : fileInput;
  const dataBuffer = new Uint8Array(rawBuffer);

  const loadingTask = pdfjsLib.getDocument({
    data: dataBuffer,
    standardFontDataUrl: STANDARD_FONT_DATA_URL,
    disableFontFace: true,
    isEvalSupported: false,
    useSystemFonts: false,
  });

  let pdf = null;

  try {
    pdf = await loadingTask.promise;
    const pagesData = await extractPagesDataParallel(pdf);
    const firstPageItems = pagesData[0]?.items || [];
    const { bank: detectedBank } = identifyBank(firstPageItems);
    const totalSaved = await aboutTransaction(pagesData, detectedBank, userId, options);

    return totalSaved;
  } catch (error) {
    console.error('Ошибка при сканировании PDF:', error);
    throw error;
  } finally {
    if (pdf) {
      await pdf.destroy().catch(() => {});
    } else {
      await loadingTask.destroy().catch(() => {});
    }
  }
}

async function extractPagesDataParallel(pdf) {
  const totalPages = pdf.numPages;
  if (totalPages < 2) return [];

  const results = new Array(totalPages - 1);
  const concurrency = Math.min(8, totalPages - 1);
  let cursor = 0;

  const worker = async () => {
    while (cursor < totalPages - 1) {
      const idx = cursor;
      cursor += 1;
      const pageNum = idx + 2;

      const page = await pdf.getPage(pageNum);
      try {
        const content = await page.getTextContent({
          disableCombineTextItems: false,
        });
        const rawItems = content.items;
        const items = [];

        for (let i = 0; i < rawItems.length; i += 1) {
          const item = rawItems[i];
          const str = item.str ? item.str.trim() : '';
          if (!str) continue;

          items.push({
            str,
            x: item.transform[4],
            y: item.transform[5],
            page: pageNum,
          });
        }

        results[idx] = { pageNum, items };
      } finally {
        page.cleanup();
      }
    }
  };

  const workers = [];
  for (let w = 0; w < concurrency; w += 1) {
    workers.push(worker());
  }

  await Promise.all(workers);
  return results;
}

const normalizeFingerprintText = (value) =>
  String(value || '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();

const buildTransactionFingerprint = (tx) => {
  const dateObj = tx.date instanceof Date ? tx.date : new Date(tx.date);
  const dateKey = dateObj.toISOString().slice(0, 10);
  const amountTiyns = Math.round(Number(tx.amount || 0) * 100);
  const bankKey = normalizeFingerprintText(tx.bank);
  const categoryKey = normalizeFingerprintText(tx.category);
  const commentaryKey = normalizeFingerprintText(tx.commentary);

  return `${dateKey}|${amountTiyns}|${bankKey}|${categoryKey}|${commentaryKey}`;
};

async function deduplicateStatementTransactions(allTransactions, context) {
  if (allTransactions.length === 0) {
    return { transactionsToInsert: [], skippedCount: 0, updatedCount: 0 };
  }

  let minTime = Infinity;
  let maxTime = -Infinity;

  for (let i = 0; i < allTransactions.length; i += 1) {
    const time = allTransactions[i].date.getTime();
    if (time < minTime) minTime = time;
    if (time > maxTime) maxTime = time;
  }

  const dateRangeFilter = {
    $gte: new Date(minTime),
    $lte: new Date(maxTime + 86399999),
  };

  const projection = '_id date amount category categoryInfo commentary bank';
  let existingDocs = [];

  if (context.scope === 'family' && context.familyId) {
    const [existingFamilyDocs, existingPersonalDocs] = await Promise.all([
      FamilyTransaction.find({
        familyId: context.familyId,
        userId: context.userId,
        bank: context.bankLabel,
        date: dateRangeFilter,
      })
        .select(projection)
        .lean(),
      Transaction.find({
        userId: context.userId,
        bank: context.bankLabel,
        date: dateRangeFilter,
      })
        .select(projection)
        .lean(),
    ]);

    for (let i = 0; i < existingFamilyDocs.length; i += 1) {
      existingDocs.push({ doc: existingFamilyDocs[i], model: FamilyTransaction });
    }
    for (let i = 0; i < existingPersonalDocs.length; i += 1) {
      existingDocs.push({ doc: existingPersonalDocs[i], model: Transaction });
    }
  } else {
    const foundDocs = await context.model
      .find({
        userId: context.userId,
        bank: context.bankLabel,
        date: dateRangeFilter,
      })
      .select(projection)
      .lean();

    for (let i = 0; i < foundDocs.length; i += 1) {
      existingDocs.push({ doc: foundDocs[i], model: context.model });
    }
  }

  if (existingDocs.length === 0) {
    return {
      transactionsToInsert: allTransactions,
      skippedCount: 0,
      updatedCount: 0,
    };
  }

  const existingBuckets = new Map();

  for (let i = 0; i < existingDocs.length; i += 1) {
    const entry = existingDocs[i];
    const fp = buildTransactionFingerprint(entry.doc);
    const bucket = existingBuckets.get(fp);
    if (bucket) {
      bucket.push(entry);
    } else {
      existingBuckets.set(fp, [entry]);
    }
  }

  const transactionsToInsert = [];
  const updatesByModel = new Map();
  let skippedCount = 0;
  let updatedCount = 0;

  for (let i = 0; i < allTransactions.length; i += 1) {
    const candidate = allTransactions[i];
    const fp = buildTransactionFingerprint(candidate);
    const bucket = existingBuckets.get(fp);

    if (bucket && bucket.length > 0) {
      const matched = bucket.shift();
      skippedCount += 1;

      if (matched.doc._id && matched.doc.categoryInfo !== candidate.categoryInfo) {
        const ops = updatesByModel.get(matched.model) || [];
        ops.push({
          updateOne: {
            filter: { _id: matched.doc._id },
            update: { $set: { categoryInfo: candidate.categoryInfo } },
          },
        });
        updatesByModel.set(matched.model, ops);
        updatedCount += 1;
      }
    } else {
      transactionsToInsert.push(candidate);
    }
  }

  if (updatesByModel.size > 0) {
    const bulkPromises = [];
    for (const [ModelRef, ops] of updatesByModel.entries()) {
      bulkPromises.push(ModelRef.bulkWrite(ops, { ordered: false }));
    }
    await Promise.all(bulkPromises);
  }

  return { transactionsToInsert, skippedCount, updatedCount };
}

async function aboutTransaction(pagesData, bankName, userId, options = {}) {
  const TransactionModel = options.model || Transaction;
  const scope = options.scope || 'personal';
  const rawExtraFields = options.extraFields || {};
  const normalizedUserId = toObjectIdIfValid(userId);
  const normalizedExtraFields = { ...rawExtraFields };

  if (normalizedExtraFields.familyId) {
    normalizedExtraFields.familyId = toObjectIdIfValid(normalizedExtraFields.familyId);
  }

  let globalTransactionNum = 1;
  const allTransactions = [];
  const dateCache = new Map();
  const now = new Date();

  const page2Items = pagesData.find((p) => p.pageNum === 2)?.items || [];
  const cardElement = page2Items.find((item) => item.str && item.str.includes('*'));

  const cardNumber = cardElement
    ? cardElement.str.replace(/•+/g, '').replace(/\s+/g, ' ').trim()
    : 'Данные не найдены';

  const bankLabel = `${bankName} ${cardNumber}`.trim();

  for (let p = 0; p < pagesData.length; p += 1) {
    const { pageNum, items } = pagesData[p];
    const parsedRows = parseKaspiPageRows(items, pageNum);

    for (let j = 0; j < parsedRows.length; j += 1) {
      const row = parsedRows[j];
      const categoryKey = categoryTransform(row.operation, row.commentary, row.cleanAmount);

      let parsedDate = dateCache.get(row.dateStr);
      if (!parsedDate) {
        parsedDate = parseDate(row.dateStr);
        dateCache.set(row.dateStr, parsedDate);
      }

      allTransactions.push({
        ...normalizedExtraFields,
        date: parsedDate,
        amount: row.cleanAmount,
        balance: null,
        category: row.operation || (row.cleanAmount > 0 ? 'Пополнение' : 'Покупка'),
        categoryInfo: categoryKey,
        bank: bankLabel,
        commentary: row.commentary || 'Детали не указаны',
        page: pageNum,
        transactionNum: globalTransactionNum,
        userId: normalizedUserId,
        createdAt: now,
        updatedAt: now,
      });
      globalTransactionNum += 1;
    }
  }

  const totalParsed = allTransactions.length;

  if (totalParsed === 0) {
    return { savedCount: 0, skippedCount: 0, totalParsed: 0 };
  }

  const { transactionsToInsert, skippedCount, updatedCount } =
    await deduplicateStatementTransactions(allTransactions, {
      model: TransactionModel,
      scope,
      userId: normalizedUserId,
      familyId: normalizedExtraFields.familyId,
      bankLabel,
    });

  if (transactionsToInsert.length === 0) {
    return {
      savedCount: 0,
      skippedCount,
      updatedCount,
      totalParsed,
    };
  }

  try {
    console.time('⚡ Пакетная вставка в MongoDB');
    const insertResult = await TransactionModel.insertMany(transactionsToInsert, {
      ordered: false,
      lean: true,
      rawResult: true,
    });
    console.timeEnd('⚡ Пакетная вставка в MongoDB');
    const savedCount =
      typeof insertResult?.insertedCount === 'number'
        ? insertResult.insertedCount
        : Array.isArray(insertResult)
          ? insertResult.length
          : transactionsToInsert.length;
    console.log(
      `✅ Сохранено новых транзакций: ${savedCount}, обновлено категорий: ${updatedCount}, пропущено дублей: ${skippedCount}`
    );
    return {
      savedCount,
      skippedCount,
      updatedCount,
      totalParsed,
    };
  } catch (err) {
    console.error('❌ Ошибка пакетной записи в MongoDB:', err);
    const partialSaved = err?.result?.insertedCount ?? err?.insertedDocs?.length ?? 0;
    if (partialSaved > 0) {
      return {
        savedCount: partialSaved,
        skippedCount,
        updatedCount,
        totalParsed,
      };
    }
    throw err;
  }
}

const PORT = process.env.PORT || 5000;

app.listen(PORT, () => {
  console.log(`Server is running on http://localhost:${PORT}`);
});
