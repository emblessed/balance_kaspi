const express = require('express');
const router = express.Router();
const mongoose = require('mongoose');
const Transaction = require('../models/Transaction');
const auth = require('../middleware/auth');

const allowedSortFields = ['date', 'amount', 'balance', 'transactionNum', 'createdAt', 'updatedAt'];

const normalizeDateRange = (dateFrom, dateTo) => {
  const query = {};

  if (dateFrom || dateTo) {
    query.date = {};

    if (dateFrom) {
      const from = new Date(dateFrom);
      from.setHours(0, 0, 0, 0);
      query.date.$gte = from;
    }

    if (dateTo) {
      const to = new Date(dateTo);
      to.setHours(23, 59, 59, 999);
      query.date.$lte = to;
    }
  }

  return query;
};

const getNextTransactionNum = async (userId) => {
  const filter = userId ? { userId } : {};
  const lastTransaction = await Transaction.findOne(filter)
    .sort({ transactionNum: -1 })
    .select('transactionNum')
    .lean();

  return (lastTransaction?.transactionNum || 0) + 1;
};

const buildTransactionPayload = (body, userId) => {
  const amount = Number(body.amount);

  if (!Number.isFinite(amount)) {
    throw new Error('Некорректная сумма операции');
  }

  if (!body.date) {
    throw new Error('Укажите дату операции');
  }

  return {
    date: new Date(body.date),
    amount,
    balance: body.balance === undefined || body.balance === '' ? undefined : Number(body.balance),
    category: body.category || body.categoryInfo || 'others',
    categoryInfo: body.categoryInfo || body.category || 'others',
    bank: body.bank || 'Общий счёт',
    commentary: body.commentary || '',
    page: body.page,
    fileId: body.fileId,
    ...(userId ? { userId } : {}),
  };
};

const computeStatsInMemory = (transactions) => {
  let incomeTiyns = 0;
  let expensesTiyns = 0;

  for (let i = 0; i < transactions.length; i += 1) {
    const amount = Number(transactions[i].amount) || 0;
    const tiyns = Math.round(amount * 100);
    if (tiyns > 0) {
      incomeTiyns += tiyns;
    } else if (tiyns < 0) {
      expensesTiyns += tiyns;
    }
  }

  return {
    income: incomeTiyns / 100,
    expenses: Math.abs(expensesTiyns) / 100,
    balance: (incomeTiyns + expensesTiyns) / 100,
  };
};

const aggregateStatsInDb = async (query) => {
  const aggregation = await Transaction.aggregate([
    { $match: query },
    {
      $group: {
        _id: null,
        income: {
          $sum: {
            $cond: [{ $gt: ['$amount', 0] }, '$amount', 0],
          },
        },
        expenses: {
          $sum: {
            $cond: [{ $lt: ['$amount', 0] }, '$amount', 0],
          },
        },
      },
    },
  ]);

  const raw = aggregation[0] || { income: 0, expenses: 0 };
  const incomeTiyns = Math.round((Number(raw.income) || 0) * 100);
  const expensesTiyns = Math.round((Number(raw.expenses) || 0) * 100);

  return {
    income: incomeTiyns / 100,
    expenses: Math.abs(expensesTiyns) / 100,
    balance: (incomeTiyns + expensesTiyns) / 100,
  };
};

router.get('/', auth, async (req, res) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, private');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');

  try {
    if (!req.user || !req.user.userId) {
      return res.status(401).json({ message: 'Пользователь не авторизован' });
    }

    const page = parseInt(req.query.page, 10) || 1;
    const limit = parseInt(req.query.limit, 10) || 50;
    const requestedSortBy = req.query.sortBy || 'date';
    const sortBy = allowedSortFields.includes(requestedSortBy)
      ? requestedSortBy
      : 'transactionNum';
    const order = req.query.order === 'asc' ? 1 : -1;
    const safePage = Math.max(1, page);
    const safeLimit = Math.max(1, Math.min(5000, limit));
    const skip = (safePage - 1) * safeLimit;
    const shouldIncludeStats = safePage === 1 && req.query.includeStats !== 'false';

    const { dateFrom, dateTo } = req.query;
    const query = normalizeDateRange(dateFrom, dateTo);
    query.userId = new mongoose.Types.ObjectId(req.user.userId);

    const sortSpec = {
      [sortBy]: order,
      ...(sortBy !== 'date' && { date: order }),
      ...(sortBy !== 'transactionNum' && { transactionNum: order }),
    };

    const findPromise = Transaction.find(query)
      .sort(sortSpec)
      .skip(skip)
      .limit(safeLimit)
      .select('-__v')
      .lean();

    if (safePage === 1 && safeLimit >= 1000) {
      const transactions = await findPromise;

      if (transactions.length < safeLimit) {
        const total = transactions.length;
        const stats = shouldIncludeStats
          ? computeStatsInMemory(transactions)
          : { income: 0, expenses: 0, balance: 0 };

        return res.json({
          total,
          page: safePage,
          limit: safeLimit,
          totalPages: Math.max(1, Math.ceil(total / safeLimit)),
          stats,
          data: transactions,
        });
      }

      const [total, stats] = await Promise.all([
        Transaction.countDocuments(query),
        shouldIncludeStats
          ? aggregateStatsInDb(query)
          : Promise.resolve({ income: 0, expenses: 0, balance: 0 }),
      ]);

      return res.json({
        total,
        page: safePage,
        limit: safeLimit,
        totalPages: Math.ceil(total / safeLimit),
        stats,
        data: transactions,
      });
    }

    const [transactions, total, stats] = await Promise.all([
      findPromise,
      Transaction.countDocuments(query),
      shouldIncludeStats
        ? aggregateStatsInDb(query)
        : Promise.resolve({ income: 0, expenses: 0, balance: 0 }),
    ]);

    return res.json({
      total,
      page: safePage,
      limit: safeLimit,
      totalPages: Math.ceil(total / safeLimit),
      stats,
      data: transactions,
    });
  } catch (error) {
    console.error('Full Error:', error);
    return res.status(500).json({
      message: 'Ошибка сервера при получении транзакций',
      error: error.message,
    });
  }
});

router.post('/', auth, async (req, res) => {
  try {
    const payload = buildTransactionPayload(req.body, req.user.userId);

    const transaction = await Transaction.create({
      ...payload,
      transactionNum: await getNextTransactionNum(req.user.userId),
    });

    res.status(201).json({
      message: 'Операция создана',
      data: transaction,
    });
  } catch (error) {
    res.status(400).json({
      message: 'Ошибка при создании операции',
      error: error.message,
    });
  }
});

router.get('/stats', auth, async (req, res) => {
  try {
    const { dateFrom, dateTo } = req.query;
    const query = normalizeDateRange(dateFrom, dateTo);
    query.userId = new mongoose.Types.ObjectId(req.user.userId);

    const stats = await Transaction.aggregate([
      { $match: query },
      {
        $group: {
          _id: '$categoryInfo',
          total: { $sum: '$amount' },
        },
      },
      { $sort: { total: -1 } },
    ]);

    res.json(stats);
  } catch (error) {
    res.status(500).json({
      message: 'Ошибка при расчете статистики по категориям',
      error: error.message,
    });
  }
});

router.put('/:id', async (req, res) => {
  try {
    const payload = buildTransactionPayload(req.body);

    const updatedTransaction = await Transaction.findByIdAndUpdate(
      req.params.id,
      { $set: payload },
      {
        new: true,
        runValidators: true,
      }
    );

    if (!updatedTransaction) {
      return res.status(404).json({
        message: 'Операция не найдена',
      });
    }

    return res.json({
      message: 'Операция обновлена',
      data: updatedTransaction,
    });
  } catch (error) {
    return res.status(400).json({
      message: 'Ошибка при обновлении операции',
      error: error.message,
    });
  }
});

router.delete('/clear', auth, async (req, res) => {
  try {
    const result = await Transaction.deleteMany({
      userId: req.user.userId,
    });

    return res.json({
      message: 'Все операции удалены',
      deletedCount: result.deletedCount || 0,
    });
  } catch (error) {
    return res.status(400).json({
      message: 'Ошибка при удалении всех операций',
      error: error.message,
    });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const deletedTransaction = await Transaction.findByIdAndDelete(req.params.id);

    if (!deletedTransaction) {
      return res.status(404).json({
        message: 'Операция не найдена',
      });
    }

    return res.json({
      message: 'Операция удалена',
      data: deletedTransaction,
    });
  } catch (error) {
    return res.status(400).json({
      message: 'Ошибка при удалении операции',
      error: error.message,
    });
  }
});

module.exports = router;
