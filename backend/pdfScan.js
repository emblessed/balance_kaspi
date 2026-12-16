const WWW_DOMAIN_RE = /www\.([a-z0-9-]+)\./;
const WHITESPACE_RE = /\s/g;
const DATE_CELL_RE = /^\d{2}\.\d{2}\.\d{2}$/;
const MONEY_CELL_RE = /^[+-]?\s*\d[\d\s]*,[\d]{2}\s*[T₸]?$/;

const PHARMACY_RE = /аптек|фарм|медсервис|лекарств|клиник|медицин|стоматолог|здоров/;
const TRANSPORT_RE =
  /yandex\.?go|яндекс.*такси|uber|такси|диди|indrive|автобус|avtobys|onay|онай|транспорт|проезд|билет/;
const FUEL_RE = /азс|helios|sinooil|qazaq oil|газпром|бензин|топливо/;
const AUTOMOBILE_RE = /автомойк|автосервис|сто |запчаст|шиномонтаж|авто/;
const RESTAURANT_RE =
  /кафе|ресторан|кофейн|coffee|столов|пицц|dodo|додо|sushi|суши|kfc|mcdonald|burger|бургер|бар|паб|доставка.*еды|glovo|wolt|chocofood/;
const CLOTHES_RE =
  /zara|bershka|l-shop|одежд|обув|бутик|stradivarius|pull.*bear|mango|hm|h&m|defacto|waikiki/;
const PRODUCTS_RE =
  /magnum|магнит|супермаркет|мини.*маркет|гастроном|маркет|продукты|хлеб|мясо|овощи|фрукты|ваш магазин|смалл|small|spar|дидар|fix price/;
const COMMUNICATION_RE = /казахтелеком|beeline|kcell|activ|tele2|altel|связь|интернет/;
const UTILITIES_RE = /коммунал|энерго|водоканал|тепло|ерц|ивц|куск/;
const HOME_RE = /дом|мебель|строй|leroy|леруа|хозмаг/;
const SERVICES_RE = /услуг|сервис|нотариус|печать|фото/;
const SHOPPING_RE = /wildberries|ozon|aliexpress|kaspi магазин|шопинг|покупк/;
const CREDITS_DETAIL_RE =
  /kaspi\s*кредит|оплата.*кредит|погашени.*кредит|кредит\s*наличн|kaspi\s*red|рассрочк/;
const FEES_DETAIL_RE =
  /комисси|годов.*обслуживан|обслуживан.*карт|абонентск.*плат/;

function identifyBank(docItems) {
  let bank = 'не определен';
  const bankSearch = docItems.find(
    (item) => item.str && item.str.toLowerCase().includes('www.')
  );

  if (bankSearch) {
    const urlText = bankSearch.str.toLowerCase();
    const match = urlText.match(WWW_DOMAIN_RE);

    if (match && match[1]) {
      const domainName = match[1];
      switch (domainName) {
        case 'kaspi':
          bank = 'Каспи Банк';
          break;
        default:
          bank = domainName.charAt(0).toUpperCase() + domainName.slice(1);
      }
    }
  }
  return { bank };
}

function parseMoneyToNumber(str) {
  if (!str) return 0;
  const cleanStr = String(str)
    .replace(WHITESPACE_RE, '')
    .replace('₸', '')
    .replace('T', '')
    .replace('+', '')
    .replace(',', '.');
  return parseFloat(cleanStr) || 0;
}

function formatMoney(val) {
  if (!val) return null;
  return String(val)
    .replace(WHITESPACE_RE, '')
    .replace(',', '.')
    .replace('+', '')
    .trim();
}


function parseDate(dateStr) {
  if (!dateStr) return new Date();
  const [day, month, shortYear] = dateStr.split('.');
  const fullYear = shortYear && shortYear.length === 2 ? `20${shortYear}` : shortYear;
  return new Date(Date.UTC(Number(fullYear), Number(month) - 1, Number(day)));
}


function categoryTransform(bankCategory, commentary = '', amount = 0) {
  const opLower = String(bankCategory || '').toLowerCase().trim();
  const detLower = String(commentary || '').toLowerCase().trim();

  if (amount > 0) {
    if (
      detLower.includes('зарплат') ||
      detLower.includes('аванс') ||
      detLower.includes('оклад')
    ) {
      return 'salary';
    }
    if (
      detLower.includes('возврат') ||
      opLower.includes('возврат') ||
      opLower.includes('покупк')
    ) {
      return 'refund';
    }
    if (opLower.includes('зачислени') && opLower.includes('кредит')) {
      return 'credits';
    }
    if (detLower.includes('банкомат') || detLower.includes('наличн')) {
      return 'cash';
    }
    if (
      opLower.includes('перевод') ||
      detLower.includes('перевод') ||
      detLower.includes('карты другого банка')
    ) {
      return 'transfers';
    }
    return 'income';
  }

  if (
    detLower.includes('возврат') ||
    opLower.includes('возврат') ||
    opLower.includes('пополнен')
  ) {
    return 'refund';
  }

  if (opLower.includes('сняти') || detLower.includes('снятие')) {
    return 'withdrawal';
  }

  if (opLower.includes('разное') || FEES_DETAIL_RE.test(detLower)) {
    return 'fees';
  }

  if (
    opLower.includes('свой счет') ||
    opLower.includes('свои счет') ||
    opLower.includes('кредит') ||
    CREDITS_DETAIL_RE.test(detLower)
  ) {
    return 'credits';
  }

  if (opLower.includes('перевод')) {
    return 'transfers';
  }


  if (PHARMACY_RE.test(detLower)) return 'pharmacy';
  if (TRANSPORT_RE.test(detLower)) return 'transport';
  if (FUEL_RE.test(detLower)) return 'fuel';
  if (AUTOMOBILE_RE.test(detLower)) return 'automobile';
  if (RESTAURANT_RE.test(detLower)) return 'restaurant';
  if (CLOTHES_RE.test(detLower)) return 'clothes';
  if (PRODUCTS_RE.test(detLower)) return 'products';
  if (COMMUNICATION_RE.test(detLower)) return 'communication';
  if (UTILITIES_RE.test(detLower)) return 'utilities';
  if (HOME_RE.test(detLower)) return 'home';
  if (SERVICES_RE.test(detLower)) return 'services';
  if (SHOPPING_RE.test(detLower)) return 'shopping';

  if (opLower.includes('покупк')) {
    return 'products';
  }

  return 'others';
}

function parseKaspiPageRows(pageItems, pageNum) {
  const maxY = pageNum === 2 ? 330 : 800;
  const minY = 40;
  const validItems = [];

  for (let i = 0; i < pageItems.length; i += 1) {
    const it = pageItems[i];
    if (it.y < minY || it.y > maxY) continue;
    const str = it.str ? it.str.trim() : '';
    if (!str) continue;
    validItems.push({ str, x: it.x, y: it.y });
  }

  validItems.sort((a, b) => b.y - a.y);

  const yGroups = [];

  for (let i = 0; i < validItems.length; i += 1) {
    const item = validItems[i];
    let group = null;

    for (let g = yGroups.length - 1; g >= 0; g -= 1) {
      const candidate = yGroups[g];
      const dy = candidate.y - item.y;
      if (dy > 4) break;
      if (Math.abs(dy) <= 4) {
        group = candidate;
      }
    }

    if (!group) {
      group = { y: item.y, items: [] };
      yGroups.push(group);
    }

    group.items.push(item);
  }

  for (let g = 0; g < yGroups.length; g += 1) {
    yGroups[g].items.sort((a, b) => a.x - b.x);
  }

  const rows = [];

  for (let r = 0; r < yGroups.length; r += 1) {
    const groupItems = yGroups[r].items;
    let dateItem = null;
    let moneyItem = null;
    let opItem = null;
    const detailParts = [];

    for (let i = 0; i < groupItems.length; i += 1) {
      const it = groupItems[i];
      if (!dateItem && it.x < 100 && DATE_CELL_RE.test(it.str)) {
        dateItem = it;
      } else if (!moneyItem && it.x >= 100 && it.x < 210 && MONEY_CELL_RE.test(it.str)) {
        moneyItem = it;
      } else if (!opItem && it.x >= 210 && it.x < 310) {
        opItem = it;
      } else if (it.x >= 310) {
        detailParts.push(it.str);
      }
    }

    if (dateItem && moneyItem) {
      let op = opItem ? opItem.str : '';
      let details = detailParts.join(' ');

      let nextIdx = r + 1;
      while (nextIdx < yGroups.length) {
        const nextGroupItems = yGroups[nextIdx].items;
        let startsNewRow = false;
        const wrappedOpParts = [];
        const wrappedDetailParts = [];

        for (let k = 0; k < nextGroupItems.length; k += 1) {
          const it = nextGroupItems[k];
          if (
            (it.x < 100 && DATE_CELL_RE.test(it.str)) ||
            (it.x >= 100 && it.x < 210 && MONEY_CELL_RE.test(it.str))
          ) {
            startsNewRow = true;
            break;
          }
          if (it.x >= 210 && it.x < 310) {
            wrappedOpParts.push(it.str);
          } else if (it.x >= 310) {
            wrappedDetailParts.push(it.str);
          }
        }

        if (startsNewRow) break;

        if (wrappedOpParts.length > 0) {
          op = (op + ' ' + wrappedOpParts.join(' ')).trim();
        }
        if (wrappedDetailParts.length > 0) {
          details = (details + ' ' + wrappedDetailParts.join(' ')).trim();
        }
        nextIdx += 1;
      }

      const cleanAmount = parseMoneyToNumber(moneyItem.str);

      rows.push({
        dateStr: dateItem.str,
        amountStr: moneyItem.str,
        cleanAmount,
        operation: op || (cleanAmount > 0 ? 'Пополнение' : 'Покупка'),
        commentary: details || 'Детали не указаны',
      });

      r = nextIdx - 1;
    }
  }

  return rows;
}


function findDateByOccurrence(items, target) {
  const datePattern = /\d{2}\.\d{2}\.\d{2}/;
  let count = 0;
  for (let i = 0; i < items.length; i += 1) {
    const val = items[i].str ? items[i].str.trim() : '';
    if (datePattern.test(val)) {
      count += 1;
      if (count === target) return { item: items[i], index: i };
    }
  }
  return null;
}

function findMoney(items, target) {
  const moneyPattern = /^[+-]?\s*\d{1,3}(?:\s\d{3})*,\d{2}\s*[T₸]?$/;
  let count = 0;
  for (let i = 0; i < items.length; i += 1) {
    const val = items[i].str ? items[i].str.trim() : '';
    if (moneyPattern.test(val)) {
      count += 1;
      if (count === target) {
        return {
          amount: formatMoney(val),
          balance: null,
        };
      }
    }
  }
  return null;
}

function findCategory(items, target) {
  const kaspiOperations = ['Покупка', 'Пополнение', 'Перевод', 'Разное', 'Снятие'];
  let count = 0;
  for (let i = 0; i < items.length; i += 1) {
    const val = items[i].str ? items[i].str.trim() : '';
    if (kaspiOperations.some((op) => val.includes(op))) {
      count += 1;
      if (count === target) return val;
    }
  }
  return 'Категория не определена';
}

function findCommentary(items, target) {
  const kaspiOperations = ['Покупка', 'Пополнение', 'Перевод', 'Разное', 'Снятие'];
  let count = 0;
  for (let i = 0; i < items.length; i += 1) {
    const val = items[i].str ? items[i].str.trim() : '';
    if (kaspiOperations.some((op) => val.includes(op))) {
      count += 1;
      if (count === target) {
        for (let j = i + 1; j < items.length; j += 1) {
          const detailVal = items[j].str ? items[j].str.trim() : '';
          if (
            detailVal.length > 0 &&
            !detailVal.match(/^[T₸]$/) &&
            !detailVal.match(/^[+-]?\d/)
          ) {
            return detailVal;
          }
        }
      }
    }
  }
  return null;
}

module.exports = {
  identifyBank,
  parseMoneyToNumber,
  formatMoney,
  parseDate,
  findDateByOccurrence,
  findMoney,
  findCategory,
  findCommentary,
  categoryTransform,
  parseKaspiPageRows,
};
